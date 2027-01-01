"""Check-ins, escalations and the tick. Day states come from app.domain.checkins; this module loads the data."""

import logging
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.audit import record_audit
from app.centre_clock import centre_now
from app.clock import Clock
from app.domain.checkins import (SETTLE_DAYS_BACK, DaySnapshot, TickAction, day_state, earlier_day_missed,
                                 tick_actions)
from app.errors import Conflict, Invalid, NotFound
from app.i18n import Text, text
from app.models import Absence, Centre, Checkin, Escalation, Senior, SeniorContact, Task, User
from app.schemas import CheckinDayOut, FamilyDayOut, FamilySeniorOut
from app.security.access import family_senior_ids
from app.services.donations import void_stale_pledges
from app.services.follow_ups import open_for_mood
from app.services.notify import alert_centre, alert_centre_for_earlier_day, notify_family, send_message
from app.sgt import sgt_datetime, sgt_day

logger = logging.getLogger(__name__)

STAFF_OUTCOMES = ("ok_forgot", "volunteer_seen_well", "unwell_referred", "away_unannounced",
                  "unreachable_emergency")
FAMILY_VIEW_DAYS = 14

# LOCK ORDER. A write path that locks more than one of these rows takes them in this order:
#   1. the senior's row (`lock_senior`, or the same SELECT ... FOR UPDATE written out);
#   2. then a task, then its meal order or item request;
#   3. then the case (the escalation row).
# A check-in, the tick, the family's reply, closing a case, sending a visit, finishing a task, ordering a meal, asking
# for goods, marking goods collected and adding an away period all start with the senior lock. So two of them about
# one senior run one after the other: they cannot deadlock, and the second reads what the first saved instead of
# overwriting it. (Closing a case cancels its visits after locking the case; that is safe only because it and the
# one path from a task to its case, finishing the task, both hold the senior lock.) The tick takes the lock with
# SKIP LOCKED and leaves a busy senior to its next run. Paths that lock one row (assigning a task, marking a
# call-back called) or a task and then its order (cancelling a meal) fit the same order.


def lock_senior(session: Session, senior_id: int) -> None:
    """Take the per-senior row lock, held until the caller's transaction ends. See the lock order above."""
    session.scalars(select(Senior.user_id).where(Senior.user_id == senior_id).with_for_update()).first()


@dataclass
class TickReport:
    family_notified: int = 0
    centre_alerted: int = 0
    pledges_voided: int = 0
    failed: int = 0  # seniors whose turn raised an error: rolled back, logged, and tried again by the next tick

    def add(self, other: "TickReport") -> None:
        self.family_notified += other.family_notified
        self.centre_alerted += other.centre_alerted
        self.pledges_voided += other.pledges_voided
        self.failed += other.failed


def make_snapshot(senior: Senior, day: date, *, checkin: Checkin | None, away: bool, has_family: bool,
                  escalation: Escalation | None) -> DaySnapshot:
    return DaySnapshot(
        window_start=sgt_datetime(day, senior.checkin_start), window_end=sgt_datetime(day, senior.checkin_end),
        checked_in_at=checkin.at if checkin else None, away=away, has_family=has_family,
        family_notified_at=escalation.family_notified_at if escalation else None,
        family_reply=escalation.family_reply if escalation else None,
        family_reply_at=escalation.family_reply_at if escalation else None,
        closed_at=escalation.closed_at if escalation else None,
        centre_alerted_at=escalation.centre_alerted_at if escalation else None,
        enrolled_at=senior.user.created_at)


def _load_snapshot(session: Session, senior: Senior, day: date) -> tuple[DaySnapshot, Escalation | None]:
    checkin = session.scalars(select(Checkin).where(Checkin.senior_id == senior.user_id, Checkin.day == day)).first()
    away = session.scalars(select(Absence.id).where(Absence.senior_id == senior.user_id, Absence.start_day <= day,
                                                    Absence.end_day >= day)).first() is not None
    has_family = session.scalars(select(SeniorContact.id).where(SeniorContact.senior_id == senior.user_id)
                                 .limit(1)).first() is not None
    # populate_existing: a locked re-read must see what other transactions committed, not the cached row.
    escalation = session.scalars(select(Escalation).where(Escalation.senior_id == senior.user_id,
                                                          Escalation.day == day)
                                 .execution_options(populate_existing=True)).first()
    return make_snapshot(senior, day, checkin=checkin, away=away, has_family=has_family,
                         escalation=escalation), escalation


def cancel_visits(session: Session, escalation: Escalation, senior_name: str, reason: Text, now: datetime) -> None:
    """Cancel the escalation's open or assigned visits and tell each assigned volunteer why."""
    for task in session.scalars(select(Task).where(Task.escalation_id == escalation.id, Task.kind == "visit",
                                                   Task.status.in_(("open", "assigned")))):
        if task.status == "assigned" and task.volunteer_id is not None:
            body = text("notice.visit_cancelled", name=senior_name, reason=reason)
            send_message(session, task.volunteer_id, "in_app", body, now)
        task.status = "cancelled"


# --- check-in ---------------------------------------------------------------------------------------------------

def existing_checkin(session: Session, senior_id: int, day: date) -> Checkin | None:
    return session.scalars(select(Checkin).where(Checkin.senior_id == senior_id, Checkin.day == day)).first()


def close_escalation_seen_well(session: Session, escalation: Escalation, senior: Senior, actor: User, source: str,
                               now: datetime) -> None:
    """Close an open case because the senior has checked in: late themselves, or seen well by a volunteer."""
    escalation.closed_at = now
    escalation.outcome = "volunteer_seen_well" if source == "volunteer" else "late_checkin"
    escalation.closed_by = actor.id
    record_audit(session, actor_id=actor.id, centre_id=senior.user.centre_id, action="escalation.closed",
                 entity_type="escalation", entity_id=escalation.id, at=now, detail={"outcome": escalation.outcome})
    cancel_visits(session, escalation, senior.user.name, text("visit_cancel.checked_in"), now)


def _record_checkin(session: Session, senior: Senior, *, source: str, mood: str | None, actor: User,
                    now: datetime) -> tuple[Checkin, bool]:
    day = sgt_day(now)
    # The same per-senior lock the tick takes, so a check-in and an escalation opening cannot both miss each other.
    lock_senior(session, senior.user_id)
    existing = existing_checkin(session, senior.user_id, day)
    if existing is not None:
        return existing, False
    checkin = Checkin(senior_id=senior.user_id, day=day, at=now, source=source, mood=mood, recorded_by=actor.id)
    try:
        with session.begin_nested():  # a savepoint, so a lost race does not undo the caller's other changes
            session.add(checkin)
            session.flush()
    except IntegrityError:  # a concurrent request recorded it first
        return existing_checkin(session, senior.user_id, day), False
    record_audit(session, actor_id=actor.id, centre_id=senior.user.centre_id, action="checkin.recorded",
                 entity_type="checkin", entity_id=checkin.id, at=now,
                 detail={"senior_id": senior.user_id, "source": source})
    # Staff who record "not good" have just spoken to the person; only the senior's own answer asks for a call.
    if source == "self" and mood == "not_good":
        open_for_mood(session, senior, now, day)
    escalation = session.scalars(select(Escalation).where(Escalation.senior_id == senior.user_id,
                                                          Escalation.day == day, Escalation.closed_at.is_(None))
                                 .with_for_update()).first()
    if escalation is not None:
        close_escalation_seen_well(session, escalation, senior, actor, source, now)
    return checkin, True


def record_checkin(session: Session, senior: Senior, *, source: str, mood: str | None, actor: User,
                   now: datetime) -> Checkin:
    """Record today's check-in inside the caller's transaction: it neither commits nor rolls back.

    Idempotent per Singapore day: a second one returns the first, unchanged. It takes the senior lock, which the
    caller's transaction then holds until it commits."""
    return _record_checkin(session, senior, source=source, mood=mood, actor=actor, now=now)[0]


def check_in(session: Session, senior: Senior, *, source: str, mood: str | None, actor: User, now: datetime) -> Checkin:
    """Record today's check-in and commit. A repeat returns the first one and releases the lock."""
    checkin, created = _record_checkin(session, senior, source=source, mood=mood, actor=actor, now=now)
    if created:
        session.commit()
    else:
        session.rollback()  # release the lock; nothing changed
    return checkin


# --- family reply and closing -------------------------------------------------------------------------------------

def get_escalation_for_family(session: Session, escalation_id: int, family: User) -> Escalation:
    escalation = session.get(Escalation, escalation_id)
    if family.role != "family" or escalation is None or escalation.senior_id not in family_senior_ids(session, family):
        raise NotFound("not_found", text("error.not_found"))
    return escalation


def family_reply(session: Session, escalation: Escalation, family_user: User, reply: str, now: datetime) -> Escalation:
    lock_senior(session, escalation.senior_id)  # first: a visit being finished right now is waited for
    session.refresh(escalation, with_for_update=True)
    if escalation.closed_at is not None:
        raise Conflict("escalation_closed", text("error.escalation_closed"))
    # A tab can outlive the Singapore day. The centre still owns outstanding work
    # after midnight, and a staff-only case never asked the family a question.
    if escalation.day != sgt_day(now) or escalation.family_notified_at is None:
        raise Conflict("family_prompt_expired", text("error.family_prompt_expired"))
    senior = session.get(Senior, escalation.senior_id)
    escalation.family_reply = reply
    escalation.family_reply_at = now
    centre_id = senior.user.centre_id
    record_audit(session, actor_id=family_user.id, centre_id=centre_id, action="escalation.family_reply",
                 entity_type="escalation", entity_id=escalation.id, at=now, detail={"reply": reply})
    if reply == "reached_ok":
        escalation.closed_at = now
        escalation.outcome = "family_confirmed_ok"
        escalation.closed_by = family_user.id
        cancel_visits(session, escalation, senior.user.name, text("visit_cancel.family_safe"), now)
    else:
        alert_centre(session, escalation, senior, now)
    session.commit()
    return escalation


def get_escalation_for_staff(session: Session, escalation_id: int, staff: User) -> Escalation:
    escalation = session.get(Escalation, escalation_id)
    senior = session.get(Senior, escalation.senior_id) if escalation else None
    if staff.role != "staff" or senior is None or senior.user.centre_id != staff.centre_id:
        raise NotFound("not_found", text("error.not_found"))
    return escalation


def close_escalation(session: Session, escalation: Escalation, staff: User, outcome: str | None, note: str | None,
                     now: datetime) -> Escalation:
    if outcome not in STAFF_OUTCOMES:
        raise Invalid("outcome_required", text("error.outcome_required", outcomes=", ".join(STAFF_OUTCOMES)))
    lock_senior(session, escalation.senior_id)  # first: a visit being finished right now is waited for
    session.refresh(escalation, with_for_update=True)
    if escalation.closed_at is not None:
        raise Conflict("escalation_closed", text("error.escalation_closed"))
    escalation.closed_at = now
    escalation.outcome = outcome
    escalation.closed_by = staff.id
    escalation.note = note
    cancel_visits(session, escalation, session.get(Senior, escalation.senior_id).user.name,
                  text("visit_cancel.case_closed"), now)
    record_audit(session, actor_id=staff.id, centre_id=staff.centre_id, action="escalation.closed",
                 entity_type="escalation", entity_id=escalation.id, at=now, detail={"outcome": outcome})
    session.commit()
    return escalation


# --- tick ---------------------------------------------------------------------------------------------------------

def _unsettled_earlier_days(session: Session, senior: Senior, today: date) -> list[date]:
    """The days before today, oldest first, that the tick never reached (see `earlier_day_missed`)."""
    first, last = today - timedelta(days=SETTLE_DAYS_BACK), today - timedelta(days=1)
    sid = senior.user_id
    checked = set(session.scalars(select(Checkin.day).where(Checkin.senior_id == sid, Checkin.day >= first,
                                                            Checkin.day <= last)))
    cases = set(session.scalars(select(Escalation.day).where(Escalation.senior_id == sid, Escalation.day >= first,
                                                             Escalation.day <= last)))
    absences = session.execute(select(Absence.start_day, Absence.end_day).where(
        Absence.senior_id == sid, Absence.start_day <= last, Absence.end_day >= first)).all()
    return [day for day in (first + timedelta(days=n) for n in range(SETTLE_DAYS_BACK))
            if earlier_day_missed(checked_in=day in checked, away=any(a <= day <= b for a, b in absences),
                                  has_case=day in cases, enrolled_at=senior.user.created_at,
                                  window_end=sgt_datetime(day, senior.checkin_end))]


def _settle_earlier_days(session: Session, senior: Senior, now: datetime) -> int:
    """Open a case, with the centre alerted directly, for each recent day whose missed check-in no tick caught: the
    scheduler was down, or the window ended after its last run of the day. Returns how many cases it opened.

    Safe to run twice: the days are read again under the senior's lock, and a day that has a case is skipped."""
    today = sgt_day(now)
    if not _unsettled_earlier_days(session, senior, today):
        session.rollback()
        return 0
    if session.scalars(select(Senior.user_id).where(Senior.user_id == senior.user_id)
                       .with_for_update(skip_locked=True)).first() is None:
        session.rollback()  # a check-in or another tick holds the lock: leave this senior to the next tick
        return 0
    opened = 0
    for day in _unsettled_earlier_days(session, senior, today):
        escalation_id = session.execute(insert(Escalation).values(senior_id=senior.user_id, day=day, opened_at=now)
                                        .on_conflict_do_nothing(constraint="uq_escalations_senior_day")
                                        .returning(Escalation.id)).scalar()
        if escalation_id is None:
            continue
        escalation = session.get(Escalation, escalation_id)
        record_audit(session, actor_id=None, centre_id=senior.user.centre_id, action="escalation.opened",
                     entity_type="escalation", entity_id=escalation.id, at=now,
                     detail={"senior_id": senior.user_id, "day": day.isoformat()})
        alert_centre_for_earlier_day(session, escalation, senior, day, now)
        opened += 1
    session.commit()
    return opened


def _tick_senior(session: Session, senior: Senior, now: datetime) -> TickReport:
    report = TickReport()
    day = sgt_day(now)
    snapshot, _ = _load_snapshot(session, senior, day)
    if not tick_actions(snapshot, now):
        session.rollback()
        return report
    # The per-senior lock, shared with check_in. If a check-in holds it, leave this senior to the next tick.
    if session.scalars(select(Senior.user_id).where(Senior.user_id == senior.user_id)
                       .with_for_update(skip_locked=True)).first() is None:
        session.rollback()
        return report
    # One escalation per senior and day: create it if missing, then lock it. A concurrent tick either waits on the
    # unique index and finds the row already handled, or skips the locked row.
    created = session.execute(insert(Escalation).values(senior_id=senior.user_id, day=day, opened_at=now)
                    .on_conflict_do_nothing(constraint="uq_escalations_senior_day")
                              .returning(Escalation.id)).first() is not None
    locked = session.scalars(select(Escalation).where(Escalation.senior_id == senior.user_id, Escalation.day == day)
                             .with_for_update(skip_locked=True).execution_options(populate_existing=True)).first()
    if locked is None:
        session.rollback()
        return report
    snapshot, escalation = _load_snapshot(session, senior, day)
    centre_id = senior.user.centre_id
    for action in tick_actions(snapshot, now):
        if action is TickAction.OPEN_NOTIFY_FAMILY and notify_family(session, escalation, senior, now):
            report.family_notified += 1
        elif action in (TickAction.OPEN_ALERT_CENTRE, TickAction.ALERT_CENTRE) and \
                alert_centre(session, escalation, senior, now):
            report.centre_alerted += 1
    if not (report.family_notified or report.centre_alerted):
        if created:  # we created it just now but a check-in or reply got there first
            session.delete(escalation)
        session.commit()
        return report
    if created:
        record_audit(session, actor_id=None, centre_id=centre_id, action="escalation.opened",
                     entity_type="escalation", entity_id=escalation.id, at=now,
                     detail={"senior_id": senior.user_id, "day": day.isoformat()})
    session.commit()
    return report


def run_tick(session: Session, centre: Centre, now: datetime) -> TickReport:
    """For every senior of the centre: settle the earlier days no tick reached, then evaluate today and send the
    notices that are due. Then void the centre's stale pledges. Safe to run twice.

    Each senior is their own transaction: one that fails is rolled back, logged and counted, and the seniors after
    it are still handled."""
    report = TickReport()
    senior_ids = list(session.scalars(select(Senior.user_id).join(User, User.id == Senior.user_id)
                                      .where(User.centre_id == centre.id).order_by(Senior.user_id)))
    for senior_id in senior_ids:
        try:
            senior = session.get(Senior, senior_id)
            if senior is None:  # removed since the list was read (a demo reset)
                continue
            report.centre_alerted += _settle_earlier_days(session, senior, now)
            report.add(_tick_senior(session, senior, now))
        except Exception as exc:
            session.rollback()
            # The senior's id and the error's type only. The error's own words and its traceback can quote the
            # statement's values (a name in a message body), so they are kept out of the ordinary log.
            logger.error("tick: senior %s failed with %s and is left to the next tick", senior_id, type(exc).__name__)
            logger.debug("tick: senior %s, the error in full", senior_id, exc_info=True)
            report.failed += 1
    report.pledges_voided = void_stale_pledges(session, centre.id, now)
    return report


def run_tick_all(session: Session, clock: Clock) -> TickReport:
    """Each centre is evaluated at its own time: a demo centre may be running ahead of the real clock."""
    report = TickReport()
    for centre in list(session.scalars(select(Centre).order_by(Centre.id))):
        report.add(run_tick(session, centre, centre_now(centre, clock)))
    return report


# --- a senior's days: the family view and the staff record's history -------------------------------------------------

def _days_back(senior: Senior, today: date, days: int) -> list[date]:
    """The last `days` Singapore days up to today, oldest first, starting no earlier than the enrolment day (a day
    before enrolment is not a missed check-in)."""
    enrolled = sgt_day(senior.user.created_at)
    return [d for d in (today - timedelta(days=n) for n in range(days - 1, -1, -1)) if d >= enrolled]


def _day_snapshots(session: Session, senior: Senior, days: list[date]) -> list[tuple[date, DaySnapshot, Checkin | None]]:
    """Each of `days` (in order, no gaps) with its snapshot and its check-in. One loader, so a day's state is found
    by one rule for the family and for staff."""
    if not days:
        return []
    sid, first, last = senior.user_id, days[0], days[-1]
    checkins = {c.day: c for c in session.scalars(select(Checkin).where(
        Checkin.senior_id == sid, Checkin.day >= first, Checkin.day <= last))}
    escalations = {e.day: e for e in session.scalars(select(Escalation).where(
        Escalation.senior_id == sid, Escalation.day >= first, Escalation.day <= last))}
    absences = list(session.scalars(select(Absence).where(
        Absence.senior_id == sid, Absence.start_day <= last, Absence.end_day >= first)))
    has_family = session.scalar(select(func.count(SeniorContact.id)).where(SeniorContact.senior_id == sid)) > 0
    return [(day, make_snapshot(senior, day, checkin=checkins.get(day),
                                away=any(a.start_day <= day <= a.end_day for a in absences),
                                has_family=has_family, escalation=escalations.get(day)), checkins.get(day))
            for day in days]


def checkin_history(session: Session, senior: Senior, days: int, now: datetime) -> list[CheckinDayOut]:
    """The staff record's check-ins: the last `days` days from the enrolment day, newest first, each with its state,
    and the time, the source and the mood of its check-in. It writes no audit entry: opening the record already
    wrote one."""
    rows = _day_snapshots(session, senior, _days_back(senior, sgt_day(now), days))
    return [CheckinDayOut(day=day, state=day_state(snapshot, now), at=checkin.at if checkin else None,
                          source=checkin.source if checkin else None, mood=checkin.mood if checkin else None)
            for day, snapshot, checkin in reversed(rows)]


def family_view(session: Session, family: User, now: datetime) -> list[FamilySeniorOut]:
    today = sgt_day(now)
    out = []
    for senior_id in sorted(family_senior_ids(session, family)):
        senior = session.get(Senior, senior_id)
        days = _days_back(senior, today, FAMILY_VIEW_DAYS) or [today]
        rows = [FamilyDayOut(day=day, state=day_state(snapshot, now).value, checked_in_at=snapshot.checked_in_at)
                for day, snapshot, _ in _day_snapshots(session, senior, days)]
        # The derived day state can change before the tick. Only a recorded
        # notification for today can supply an answer target for today's card.
        open_escalation = session.scalar(select(Escalation).where(
            Escalation.senior_id == senior_id, Escalation.day == today,
            Escalation.family_notified_at.is_not(None), Escalation.closed_at.is_(None)))
        out.append(FamilySeniorOut(senior_id=senior_id, name=senior.user.name, days=rows,
                                   open_escalation_id=open_escalation.id if open_escalation else None,
                                   family_reply=open_escalation.family_reply if open_escalation else None))
    return out
