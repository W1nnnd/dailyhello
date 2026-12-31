// Mirrors services/core-api/app/schemas.py (same names). Times are UTC ISO strings; dates are "YYYY-MM-DD".

export type Role = "staff" | "volunteer" | "senior" | "family" | "donor";

/** What a person reads; the server also writes their messages in it. */
export type Language = "en" | "zh";

export interface UserOut {
  id: number;
  name: string;
  role: Role;
  centre_id: number;
  language: Language;
}

/** PATCH /api/auth/me: what a signed-in person may change about their own account. */
export interface UpdateMeIn {
  language: Language;
}

export interface CentreOut {
  id: number;
  name: string;
}

export interface LoginIn {
  email: string;
  password: string;
}

/** `phone` is +65 followed by 8 digits; `pin` is exactly 6 digits. */
export interface SeniorLoginIn {
  phone: string;
  pin: string;
}

export interface TokenOut {
  access_token: string;
  token_type: "bearer";
  user: UserOut;
}

export interface RegisterDonorIn {
  name: string;
  email: string;
  password: string;
  centre_id: number;
  /** The language the form was filled in; the new account starts in it ("en" when left out). */
  language?: Language;
}

/** `set_to` must carry a timezone, e.g. "2026-12-01T10:00:00+08:00". */
export interface DemoClockIn {
  set_to: string;
}

export interface DemoClockOut {
  now: string;
  offset_minutes: number;
  is_demo: boolean;
}

// --- the senior's own pages ---------------------------------------------------------------------------------

export type Mood = "good" | "okay" | "not_good";

export interface CheckinIn {
  mood?: Mood | null;
}

export interface CheckinOut {
  id: number;
  senior_id: number;
  day: string;
  at: string;
  source: "self" | "staff" | "volunteer";
  mood: Mood | null;
}

export interface SeniorVisitOut {
  kind: string;
  window_start: string | null;
  window_end: string | null;
  volunteer_first_name: string;
}

export type MealKind = "lunch" | "dinner";

export interface SeniorMealOut {
  id: number;
  meal: MealKind;
  dish_name: string;
  dish_name_zh?: string | null; // null: an order made before names were translated
  stall_name: string;
  stall_name_zh?: string | null;
  window_start: string;
  window_end: string;
  status: string; // placed, delivered, failed (cancelled orders are left out)
}

export interface SeniorGoodsOut {
  category: string; // the code: the page names it in the reader's language
  category_name: string;
  qty: number;
  status: string;
  delivery: Delivery; // brought by a volunteer, or collected at the centre
}

/** An away period: the senior, their family and staff all see the same, with no names. Days are "YYYY-MM-DD". */
export interface AbsenceOut {
  id: number;
  start_day: string;
  end_day: string;
  reason: string | null;
  in_progress: boolean; // it has started: removing it now ends it today
}

export interface AbsenceIn {
  start_day: string;
  end_day: string;
  reason: string | null;
}

export interface SeniorTodayOut {
  checked_in_at: string | null;
  mood: Mood | null; // the senior's own answer at check-in
  visits: SeniorVisitOut[];
  meals: SeniorMealOut[];
  goods: SeniorGoodsOut[];
}

export interface MealCentreOut {
  id: string;
  name: string;
  address: string;
  distance_m: number;
}

export interface MealOptionsOut {
  centres: MealCentreOut[];
  credit_left_cents: number;
  order_closes_at: string;
}

export type DishTag = "soft" | "less_oil_salt" | "beef" | "pork";

/** Where a dish clashes with the senior's diet notes. Never blocks an order. */
export type DietWarning = "has_beef" | "has_pork" | "not_soft" | "not_less_oil_salt";

export interface DishOut {
  id: string;
  name: string;
  name_zh?: string | null;
  price_cents: number;
  tags: DishTag[];
  diet_warnings: DietWarning[]; // in a fixed order; empty when nothing clashes
}

export interface StallOut {
  id: string;
  name: string;
  name_zh?: string | null;
  dishes: DishOut[];
}

export interface MealIn {
  dish_id: string;
  meal: MealKind;
}

export interface MealOrderOut {
  id: number;
  day: string;
  meal: MealKind;
  centre_id: string;
  centre_name: string;
  stall_name: string;
  stall_name_zh?: string | null;
  dish_id: string;
  dish_name: string;
  dish_name_zh?: string | null;
  price_cents: number;
  tags: DishTag[];
  status: "placed" | "cancelled" | "delivered" | "failed";
  window_start: string;
  window_end: string;
}

export interface ItemOut {
  category: string;
  name: string;
  in_stock: boolean;
  allowance_left: number;
}

export type Delivery = "deliver" | "collect";

export interface ItemRequestIn {
  category: string;
  qty: number;
  delivery: Delivery;
}

export interface ItemRequestOut {
  id: number;
  category: string;
  name: string;
  qty: number;
  delivery: Delivery;
  status: string; // allocated or queued
  created_at: string;
}

// --- family, volunteer and donor pages -------------------------------------------------------------------------

/** A day's care state, as the server names it (app/domain/checkins.py `DayState`). */
export type DayState = "NOT_YET" | "WAITING" | "CHECKED_IN" | "AWAY" | "FAMILY_ALERTED" | "CENTRE_ALERTED" | "CLOSED";

export interface FamilyDayOut {
  day: string;
  state: DayState;
  checked_in_at: string | null;
}

/** One linked senior: up to 14 days, oldest first (days before enrolment are left out). */
export interface FamilySeniorOut {
  senior_id: number;
  name: string;
  days: FamilyDayOut[];
  open_escalation_id: number | null;
  family_reply: FamilyReply | null; // the family's answer on the open case, if any
}

export type FamilyReply = "reached_ok" | "not_reached";

export interface FamilyReplyIn {
  reply: FamilyReply;
}

export interface FamilyEscalationOut {
  id: number;
  senior_id: number;
  day: string;
  family_reply: FamilyReply | null;
  closed_at: string | null;
}

export interface MessageOut {
  id: number;
  channel: "sms" | "in_app";
  body: string;
  created_at: string;
  read_at: string | null;
}

export type TaskKind = "visit" | "meal" | "goods";

/** A task as its volunteer sees it: no mood, health notes or family details. */
export interface VolunteerTaskOut {
  id: number;
  kind: TaskKind;
  senior_name: string;
  address: string | null;
  window_start: string | null;
  window_end: string | null;
  items: string[];
  meal: string | null;
  care_note: string | null;
  status: string;
}

export interface TaskDoneIn {
  seen_well: boolean;
  note?: string;
}

export interface TaskFailedIn {
  reason: string;
}

export interface ItemCategoryOut {
  code: string;
  name: string;
  monthly_limit: number;
  is_food: boolean;
  is_appliance: boolean;
}

export type PledgeCondition = "new" | "used";

export interface PledgeIn {
  category: string;
  qty: number;
  expiry_date?: string | null;
  condition: PledgeCondition;
  drop_off_date: string;
}

export interface PledgeOut {
  id: number;
  category: string;
  qty: number;
  status: string;
  expiry_date: string | null;
  condition: string;
  drop_off_date: string;
}

/** What a donor sees of their own pledge: counts only, never who received anything. */
export interface DonorPledgeOut {
  id: number;
  category: string;
  qty: number;
  status: "pledged" | "received" | "void";
  received: number;
  distributed: number;
  remaining: number;
  written_off: number;
}

// --- staff pages -------------------------------------------------------------------------------------------------

export interface TodayMeal {
  meal: MealKind;
  dish_name: string;
  stall_name: string;
  window_start: string;
  window_end: string;
  status: "placed" | "delivered" | "failed";
}

export interface TodayGoods {
  category: string;
  category_name: string;
  qty: number;
  status: string; // the request: allocated, delivered
  task_status: string; // the delivery task: open, assigned, done, failed
}

/** One senior on the staff today board. `escalation_id` is today's case, else the latest earlier one still open. */
/** A staff call-back: a senior who said at check-in that they do not feel well, or one a volunteer could not see or
 *  found unwell (with the volunteer's words in `detail`). Staff only. */
export interface FollowUpOut {
  id: number;
  reason: "mood_not_good" | "volunteer_concern";
  created_at: string;
  done_at: string | null;
  note: string | null; // what they said, as staff wrote it
  detail: string | null; // volunteer_concern: what the volunteer found
}

/** One day of a senior's check-in history, on the staff record. Staff only: it carries the mood. */
export interface CheckinDayOut {
  day: string; // a Singapore calendar date, "2026-12-01"
  state: DayState; // by the same rule as the board and the family view
  at: string | null; // when they checked in that day
  source: "self" | "staff" | "volunteer" | null;
  mood: Mood | null;
}

export interface FollowUpDoneIn {
  note?: string; // trimmed, at most 500 characters
}

export interface TodayRow {
  senior_id: number;
  name: string;
  state: DayState;
  checked_in_at: string | null;
  escalation_id: number | null;
  escalation_stage: "family" | "centre" | null;
  unclosed_earlier: number;
  meals: TodayMeal[];
  goods: TodayGoods[];
  overdue_deliveries: number;
  family_asked_at: string | null; // of the row's case
  centre_alerted_at: string | null;
  follow_up: FollowUpOut | null; // the row's call-back: an open one of any day first, else one done today
  concerns: ConcernOut[]; // every open volunteer concern, oldest first, shown whatever the main line says
}

/** A volunteer's "No. I did not see them, or they were not well", still to be called about. Staff only.
 *  `at` is when it was raised, which may be on an earlier day. */
export interface ConcernOut {
  id: number;
  words: string | null;
  volunteer_name: string | null;
  at: string;
}

/** Already sorted: centre alerted, unclosed earlier cases, family asked, open call-backs, waiting, not yet, closed, checked in, away. */
export interface TodayOut {
  rows: TodayRow[];
}

export type TaskStatus = "open" | "assigned" | "done" | "failed" | "cancelled";

/** A task as staff see it on the tasks page. */
export interface StaffTaskOut {
  id: number;
  kind: TaskKind;
  senior_id: number | null;
  senior_name: string;
  address: string | null;
  window_start: string | null;
  window_end: string | null;
  status: TaskStatus;
  volunteer_id: number | null;
  volunteer_name: string | null;
  what: string; // one line: the meal, the items, or "Home visit"
  escalation_id: number | null;
  seen_well: boolean | null;
  note: string | null; // the volunteer's note, or their reason when the task failed
  completed_at: string | null;
  overdue: boolean;
}

export interface StaffUserOut {
  id: number;
  name: string;
  email: string | null;
  role: Role;
}

export interface AssignIn {
  volunteer_id: number;
}

export interface EscalationVisitOut {
  id: number;
  volunteer_name: string | null;
  status: TaskStatus;
  window_end: string | null;
  completed_at: string | null;
  seen_well: boolean | null;
  note: string | null;
}

export type StaffOutcome =
  | "ok_forgot"
  | "volunteer_seen_well"
  | "unwell_referred"
  | "away_unannounced"
  | "unreachable_emergency";
/** Every way a case ends: the five staff outcomes, the family's answer and a late check-in. */
export type Outcome = StaffOutcome | "family_confirmed_ok" | "late_checkin";

export interface EscalationDetailOut {
  id: number;
  senior_id: number;
  senior_name: string;
  day: string;
  opened_at: string;
  family_contact_name: string | null; // the first contact, who receives the family notice
  family_notified_at: string | null;
  family_reply: FamilyReply | null;
  family_reply_at: string | null;
  centre_alerted_at: string | null;
  closed_at: string | null;
  outcome: Outcome | null;
  note: string | null;
  visits: EscalationVisitOut[];
}

export interface CloseEscalationIn {
  outcome: StaffOutcome;
  note?: string;
}

export interface ContactOut {
  family_id: number;
  family_name: string;
  priority: number;
}

export type DietFlag = "soft" | "less_oil_salt" | "no_beef" | "no_pork";

/** The staff view of a senior returned by enrolment and edits. Times are "07:00:00". */
export interface SeniorOut {
  id: number;
  name: string;
  phone: string;
  address: string;
  x: number;
  y: number;
  checkin_start: string;
  checkin_end: string;
  diet_flags: DietFlag[];
  weekly_meal_credit_cents: number;
  consent_at: string;
  staff_notes: string | null;
  care_note: string | null; // the visit note: volunteers see it on their tasks
}

/** The unaudited register contains only the fields displayed in the list. */
export interface SeniorListOut extends Pick<SeniorOut,
  "id" | "name" | "phone" | "address" | "checkin_start" | "checkin_end" | "diet_flags"
> {
  contact_count: number;
}

/** The staff view of one senior. Reading it is audited. */
export interface SeniorDetailOut extends SeniorOut {
  /** Always sent by the server (only the detail carries it). Optional here so a test's fixture may leave it out: "en". */
  language?: Language;
  contacts: ContactOut[];
}

/** `consent` must be true, or the server answers 422 `consent_required`. */
export interface CreateSeniorIn {
  name: string;
  phone: string;
  pin: string;
  address: string;
  x: number | null;
  y: number | null;
  checkin_start: string; // "07:00"
  checkin_end: string;
  diet_flags: DietFlag[];
  language: Language;
  consent: boolean;
}

/** Only the fields sent change; `staff_notes` and `care_note` may be null to clear them. */
export interface UpdateSeniorIn {
  checkin_start?: string;
  checkin_end?: string;
  diet_flags?: DietFlag[];
  address?: string;
  x?: number | null;
  y?: number | null;
  staff_notes?: string | null;
  care_note?: string | null;
  language?: Language;
}

export interface ResetPinIn {
  pin: string;
}

export interface ContactIn {
  family_id: number;
  priority: 1 | 2;
}

export interface CreateUserIn {
  role: "volunteer" | "family";
  name: string;
  email: string;
  password: string;
  language: Language;
}

/** A pledge as staff see it, with the donor's name. */
export interface StaffPledgeOut {
  id: number;
  donor_name: string;
  category: string;
  category_name: string;
  qty: number;
  expiry_date: string | null;
  condition: string;
  drop_off_date: string;
  status: "pledged" | "received" | "void";
  received_qty: number | null;
}

export interface ReceiveIn {
  qty: number;
}

export interface StockLotOut {
  id: number;
  category: string;
  name: string;
  qty_remaining: number;
  expiry_date: string | null;
  near_expiry: boolean;
  expired: boolean;
  received_at: string;
  pledge_id: number;
}

export interface StockTotalOut {
  category: string;
  name: string;
  qty_remaining: number;
  qty_available: number; // not counting expired lots
}

export interface StockOut {
  lots: StockLotOut[];
  totals: StockTotalOut[];
}

export interface WriteOffIn {
  qty: number;
  reason: string;
}

export type ItemRequestStatus = "queued" | "allocated" | "delivered" | "collected" | "cancelled";

export interface StaffItemRequestOut {
  id: number;
  category: string;
  name: string;
  qty: number;
  delivery: Delivery;
  status: ItemRequestStatus;
  created_at: string;
  senior_id: number;
  senior_name: string;
  task_id: number | null;
  task_status: TaskStatus | null;
}

/** A simulated text message: nothing is sent to a real phone. */
export interface OutboxOut {
  id: number;
  recipient_name: string;
  body: string;
  created_at: string;
}

/** One activity row. `actor_name` is null for the scheduled check; `subject` is whom or what it is about. */
export interface AuditOut {
  id: number;
  actor_id: number | null;
  actor_name: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  subject: string | null;
  detail: Record<string, unknown>;
  at: string;
}
