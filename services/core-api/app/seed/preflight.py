"""Read-only checks for ./rehearse.sh. This command never signs in, moves the clock or seeds data."""

import sys
from datetime import timedelta

from sqlalchemy import create_engine, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.centre_clock import centre_now
from app.clock import Clock, SystemClock
from app.config import Settings
from app.errors import BadGateway, NotFound
from app.hawker_client import HawkerClient, HttpHawkerClient
from app.models import Centre, Checkin, Escalation, Senior, User
from app.seed.demo import SENIORS
from app.services.meals import NEARBY_CENTRES
from app.sgt import sgt_day


class NotReady(Exception):
    """A missing rehearsal dependency. Only show non-sensitive diagnostics to the operator."""


def check(session: Session, clock: Clock, directory: HawkerClient) -> str:
    phones = {spec.key: spec.phone for spec in SENIORS}
    centre = session.scalar(select(Centre).where(Centre.is_demo))
    if centre is None:
        raise NotReady("No demo centre in the rehearsal database.")
    people = dict(session.execute(
        select(User.phone, User.id).where(User.centre_id == centre.id, User.is_demo, User.role == "senior")
    ).all())
    if not all(phones[key] in people for key in ("tan", "lim", "rajan")):
        raise NotReady("The rehearsal database is missing a demo resident.")

    day = sgt_day(centre_now(centre, clock))
    tan, lim, rajan = (people[phones[key]] for key in ("tan", "lim", "rajan"))
    location = session.execute(select(Senior.x, Senior.y).where(Senior.user_id == tan)).first()
    if location is None:
        raise NotReady("The demo lunch profile is missing.")
    checked = set(session.scalars(select(Checkin.senior_id).where(Checkin.day == day,
                                                                  Checkin.senior_id.in_([tan, lim, rajan]))))
    earlier = session.scalar(select(Escalation.id).where(Escalation.senior_id == rajan,
                                                        Escalation.day == day - timedelta(days=1),
                                                        Escalation.closed_at.is_(None)))
    started = session.scalar(select(Escalation.id).where(Escalation.day == day,
                                                        Escalation.senior_id.in_([tan, lim])))

    try:
        centres = directory.nearest(location.x, location.y, day, NEARBY_CENTRES)
        menu = next((c for c in centres if any(stall["dishes"] for stall in directory.stalls(c["id"]))), None)
    except (BadGateway, NotFound) as exc:
        raise NotReady("Menu lookup failed. Check hawker-directory and the service token.") from exc
    if menu is None:
        raise NotReady(f"No lunch menu in the nearest open centres for {day} SGT.")

    summary = f"Database and menu reachable for {day} SGT. Lunch option: {menu['name']}."
    if checked != {rajan} or earlier is None or started is not None:
        summary += ("\nWarning: the board differs from the opening scene. Keep this run to continue it. "
                    "Only use ./rehearse.sh reset if you intend to discard the rehearsal data.")
    return summary


def main() -> int:
    settings = Settings()
    engine = create_engine(settings.database_url, connect_args={
        "connect_timeout": 3, "options": "-c default_transaction_read_only=on -c statement_timeout=3000",
    })
    try:
        with Session(engine) as session:
            directory = HttpHawkerClient(settings.hawker_directory_url, settings.service_token)
            print(check(session, SystemClock(), directory))
    except NotReady as exc:
        print(exc, file=sys.stderr)
        return 1
    except SQLAlchemyError:
        print("Cannot read the rehearsal database. Check db and migrations.", file=sys.stderr)
        return 1
    finally:
        engine.dispose()
    return 0


if __name__ == "__main__":
    sys.exit(main())
