"""Delete the demo centre (and everything that belongs to it) and build it again. Other centres are never touched.

Runs as the database OWNER: the runtime role may not delete audit entries.
Usage:  python -m app.seed.reset_demo [--if-missing] [--if-demo-mode]
        (--if-missing builds the demo centre only when there is none: used at start-up.
         --if-demo-mode does nothing unless the DEMO_MODE setting is on: used by the image's start command.)
The demo clock is set so that the demo centre's "now" is 08:00 SGT on today's date.
"""

import os
import sys
from datetime import datetime, time

from sqlalchemy import create_engine, delete, or_, select
from sqlalchemy.orm import Session

from app.clock import SystemClock
from app.config import Settings
from app.models import (Absence, Allocation, AuditEntry, Centre, Checkin, Escalation, FollowUp, ItemRequest, MealOrder,
                        Message, Pledge, Senior, SeniorContact, StockLot, Task, User)
from app.seed.demo import DEMO_PASSWORD, DEMO_PIN, build_demo, demo_logins
from app.sgt import sgt_datetime, sgt_day


def _delete_demo(s: Session) -> None:
    centres = select(Centre.id).where(Centre.is_demo)
    # Everyone of the demo centre, by centre and not by the demo flag: a donor who registered on the public page and
    # the people demo staff added carry no flag, and would otherwise be left behind holding the centre.
    users = select(User.id).where(User.centre_id.in_(centres))
    requests = select(ItemRequest.id).where(ItemRequest.centre_id.in_(centres))
    lots = select(StockLot.id).where(StockLot.centre_id.in_(centres))
    # Children before parents, so no foreign key is ever left dangling.
    s.execute(delete(Allocation).where(or_(Allocation.request_id.in_(requests), Allocation.lot_id.in_(lots))))
    s.execute(delete(Task).where(or_(Task.centre_id.in_(centres), Task.senior_id.in_(users),
                                     Task.volunteer_id.in_(users))))
    s.execute(delete(ItemRequest).where(ItemRequest.centre_id.in_(centres)))
    s.execute(delete(StockLot).where(StockLot.centre_id.in_(centres)))
    s.execute(delete(Pledge).where(or_(Pledge.centre_id.in_(centres), Pledge.donor_id.in_(users))))
    s.execute(delete(MealOrder).where(MealOrder.senior_id.in_(users)))
    s.execute(delete(Escalation).where(Escalation.senior_id.in_(users)))
    s.execute(delete(Checkin).where(Checkin.senior_id.in_(users)))
    s.execute(delete(FollowUp).where(or_(FollowUp.centre_id.in_(centres), FollowUp.senior_id.in_(users))))
    s.execute(delete(Absence).where(Absence.senior_id.in_(users)))
    s.execute(delete(AuditEntry).where(or_(AuditEntry.centre_id.in_(centres), AuditEntry.actor_id.in_(users))))
    s.execute(delete(Message).where(Message.user_id.in_(users)))
    s.execute(delete(SeniorContact).where(SeniorContact.senior_id.in_(users)))
    s.execute(delete(Senior).where(Senior.user_id.in_(users)))
    s.execute(delete(User).where(User.centre_id.in_(centres)))
    s.execute(delete(Centre).where(Centre.is_demo))
    s.flush()


def reset_demo(session: Session, real_now: datetime) -> Centre:
    """Rebuild the demo centre. Its clock is moved so that its "now" is 08:00 SGT today (the offset may be negative)."""
    _delete_demo(session)
    demo_now = sgt_datetime(sgt_day(real_now), time(8, 0))
    offset = round((demo_now - real_now).total_seconds() / 60)
    return build_demo(session, demo_now, offset_minutes=offset)  # commits


def main() -> None:
    if "--if-demo-mode" in sys.argv and not Settings().demo_mode:
        print("DEMO_MODE is off: no demo data built.")
        return
    engine = create_engine(os.environ["DATABASE_OWNER_URL"])
    with Session(engine) as session:
        if "--if-missing" in sys.argv and session.scalars(select(Centre.id).where(Centre.is_demo)).first():
            print("Demo centre already exists: left as it is.")
            engine.dispose()
            return
        reset_demo(session, SystemClock().now())
    engine.dispose()
    if Settings().classroom:
        print("Classroom sample ready. Sign in with the privately assigned accounts.")
        return
    print("Demo centre rebuilt. The demo clock reads 08:00 Singapore time today. Logins:")
    print("\n".join("  " + line for line in demo_logins()))
    print(f"(staff, volunteers, family and donors use password {DEMO_PASSWORD}; seniors use PIN {DEMO_PIN})")


if __name__ == "__main__":
    main()
