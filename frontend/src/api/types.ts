// Mirrors services/core-api/app/schemas.py (same names). Times are UTC ISO strings; dates are "YYYY-MM-DD".

export type Role = "staff" | "volunteer" | "senior" | "family" | "donor";

export interface UserOut {
  id: number;
  name: string;
  role: Role;
  centre_id: number;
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
  stall_name: string;
  window_start: string;
  window_end: string;
  status: string; // placed, delivered, failed (cancelled orders are left out)
}

export interface SeniorGoodsOut {
  category_name: string;
  qty: number;
  status: string;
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

export interface DishOut {
  id: string;
  name: string;
  price_cents: number;
  tags: DishTag[];
}

export interface StallOut {
  id: string;
  name: string;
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
  dish_id: string;
  dish_name: string;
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
