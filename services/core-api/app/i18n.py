"""Every sentence the server writes, in English and Simplified Chinese, and how one is rendered for its reader.

A sentence is carried as a `Text` (a catalogue key and its parameters) until it is known who reads it: an error is
rendered in the request's language (`request_lang`), a message in its recipient's `users.language` when it is sent.
A parameter that is itself a `Text` is rendered in the same language; a `date` reads `Fri 27 Nov` or `11月27日（周五）`.
The English sentences are the ones the server wrote before there was a second language, unchanged.
"""

import re
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Literal

from fastapi import Request

Lang = Literal["en", "zh"]

_WEEKDAYS_ZH = "一二三四五六日"


@dataclass(frozen=True)
class Text:
    key: str
    params: dict = field(default_factory=dict)


def text(key: str, **params) -> Text:
    if key not in CATALOGUE:
        raise KeyError(f"no catalogue entry {key!r}")
    return Text(key, params)


def _date(day: date, lang: Lang) -> str:
    if lang == "zh":
        return f"{day.month}月{day.day}日（周{_WEEKDAYS_ZH[day.weekday()]}）"
    return f"{day:%a} {day.day} {day:%b}"


def _param(value, lang: Lang):
    if isinstance(value, Text):
        return render(value, lang)
    if isinstance(value, date) and not isinstance(value, datetime):
        return _date(value, lang)
    return value


# Chinese characters, and the full-width punctuation that counts as Chinese when spaces are settled.
_HAN = "\u3400-\u9fff"
_CHINESE = _HAN + "\uff08\uff09\uff0c\u3002\uff1a\uff1b\uff1f\uff01\u3001\u201c\u201d\u300c\u300d"
_BETWEEN_CHINESE = re.compile(f"([{_CHINESE}]) +(?=[{_CHINESE}])")
_HAN_THEN_LATIN = re.compile(f"([{_HAN}]) *([A-Za-z0-9])")
_LATIN_THEN_HAN = re.compile(f"([A-Za-z0-9]) *([{_HAN}])")
_A_DATE = re.compile(r"\d+[年月]")


def tidy_chinese(sentence: str) -> str:
    """Settle the spaces of a Chinese sentence once its values are filled in: none between Chinese and Chinese, exactly
    one between a Chinese character and an ASCII letter or digit, except inside a date (`2026年12月1日`,
    `11月26日至12月3日`, where 至 follows 日). Spaces between Latin words are never touched. The frontend's `tidyChinese` is the same rule."""
    sentence = _BETWEEN_CHINESE.sub(r"\1", sentence)

    def han_then_latin(m: re.Match) -> str:
        han, latin = m.group(1), m.group(2)
        # 至 joins two dates ("11月26日至12月3日") only straight after 日; anywhere else it keeps a space before a date
        after_day = m.start(1) > 0 and m.string[m.start(1) - 1] == "日"
        in_date = latin.isdigit() and (han in "年月" or (han == "至" and after_day and _A_DATE.match(m.string, m.start(2))))
        return han + ("" if in_date else " ") + latin

    def latin_then_han(m: re.Match) -> str:
        latin, han = m.group(1), m.group(2)
        return latin + ("" if latin.isdigit() and han in "年月日" else " ") + han

    return _LATIN_THEN_HAN.sub(latin_then_han, _HAN_THEN_LATIN.sub(han_then_latin, sentence))


def render(value: "str | Text", lang: Lang) -> str:
    if isinstance(value, str):
        return value
    params = {name: _param(v, lang) for name, v in value.params.items()}
    sentence = CATALOGUE[value.key][lang].format(**params)
    return tidy_chinese(sentence) if lang == "zh" else sentence


def request_lang(request: Request) -> Lang:
    """Only the first tag of Accept-Language counts: `zh` in any form gives Chinese, anything else English."""
    first = request.headers.get("accept-language", "").split(",")[0].split(";")[0].strip().lower()
    return "zh" if first.replace("_", "-").split("-")[0] == "zh" else "en"


CATALOGUE: dict[str, dict[Lang, str]] = {
    # --- words used inside sentences ---------------------------------------------------------------------------
    "meal.lunch": {"en": "lunch", "zh": "午餐"},
    "meal.dinner": {"en": "dinner", "zh": "晚餐"},
    "task_kind.visit": {"en": "visit", "zh": "探访"},
    "task_kind.meal": {"en": "meal", "zh": "送餐"},
    "task_kind.goods": {"en": "goods", "zh": "派送"},
    "category.rice": {"en": "Rice (5 kg bag)", "zh": "白米（5 公斤）"},
    "category.oil": {"en": "Cooking oil (2 L)", "zh": "食用油（2 升）"},
    "category.canned": {"en": "Canned food (can)", "zh": "罐头食品（罐）"},
    "category.milk_powder": {"en": "Milk powder (tin)", "zh": "奶粉（罐）"},
    "category.adult_diapers": {"en": "Adult diapers (pack)", "zh": "成人纸尿片（包）"},
    "category.wet_wipes": {"en": "Wet wipes (pack)", "zh": "湿纸巾（包）"},
    "category.fan": {"en": "Fan", "zh": "电风扇"},
    "category.kettle": {"en": "Electric kettle", "zh": "电热水壶"},
    "person.unknown": {"en": "unknown", "zh": "未知"},
    "visit_cancel.checked_in": {"en": "they have checked in", "zh": "长者已报平安"},
    "visit_cancel.family_safe": {"en": "the family has confirmed they are safe", "zh": "家属已确认长者平安"},
    "visit_cancel.case_closed": {"en": "the case is closed", "zh": "个案已结案"},

    # --- wording in task lists and the activity log -----------------------------------------------------------
    "task_what.visit": {"en": "Home visit", "zh": "上门探访"},
    "task_what.goods": {"en": "Goods delivery", "zh": "物资派送"},
    "task_what.meal": {"en": "Meal delivery", "zh": "送餐"},
    "meal.label": {"en": "{dish_name} from {stall_name}, {centre_name}",
                   "zh": "{stall_name}的{dish_name}，{centre_name}"},
    "subject.item_request": {"en": "{category} × {qty} for {name}", "zh": "{category} × {qty}，给 {name}"},
    "subject.pledge": {"en": "{category} × {qty} from {name}", "zh": "{category} × {qty}，来自 {name}"},

    # --- errors ------------------------------------------------------------------------------------------------
    "error.not_found": {"en": "Not found", "zh": "找不到相关内容"},
    "error.classroom_only": {"en": "Please use the assigned demo account.", "zh": "请使用分配的演示账号。"},
    "error.forbidden": {"en": "You do not have access to this.", "zh": "您没有权限进行此操作。"},
    "error.sign_in": {"en": "Please sign in.", "zh": "请登录。"},
    "error.sign_in_again": {"en": "Please sign in again.", "zh": "请重新登录。"},
    "error.session_expired": {"en": "Your session has expired. Please sign in again.",
                              "zh": "登录已过期。请重新登录。"},
    "error.invalid_service_token": {"en": "Invalid service token", "zh": "服务令牌无效"},
    "error.wrong_password": {"en": "Email or password is incorrect", "zh": "电邮或密码不正确"},
    "error.wrong_pin": {"en": "Phone or PIN is incorrect", "zh": "手机号码或 6 位数字密码不正确"},
    "error.account_locked": {"en": "Too many wrong attempts. Try again in 15 minutes.",
                             "zh": "错误次数太多。请 15 分钟后再试。"},
    "error.centre_not_found": {"en": "Choose a centre from the list", "zh": "请从列表中选择一个中心"},
    "error.email_taken": {"en": "An account with this email already exists", "zh": "这个电邮地址已经注册过账户了"},
    "error.phone_taken": {"en": "An account with this phone number already exists",
                          "zh": "这个手机号码已经注册过账户了"},
    "error.consent_required": {"en": "The senior's consent must be recorded before enrolment",
                               "zh": "登记长者之前，必须先记录长者的同意"},
    "error.invalid_window": {"en": "The check-in window must end after it starts",
                             "zh": "报平安时段的结束时间必须晚于开始时间"},
    "error.contact_conflict": {"en": "This priority is taken, or this person is already a contact",
                               "zh": "这个联系顺序已被占用，或此人已经是家属联系人"},
    "error.not_demo_centre": {"en": "The demo clock is only available in the demo centre.",
                              "zh": "只有演示中心可以调整演示时间。"},
    "error.demo_time_out_of_range": {"en": "Choose a time with a timezone, within 7 days of now.",
                                     "zh": "请选择带时区的时间，且与实际时间相差不超过 7 天。"},
    "error.start_in_past": {"en": "The first day cannot be in the past", "zh": "第一天不能早于今天"},
    "error.bad_range": {"en": "The last day must be on or after the first day", "zh": "最后一天不能早于第一天"},
    "error.too_long": {"en": "Choose {days} days or fewer", "zh": "最多只能选 {days} 天"},
    "error.case_open": {"en": "Today's missed check-in is still open. Close it first",
                        "zh": "今天未报平安的个案还没有结案。请先结案"},
    "error.overlaps": {"en": "These dates overlap an away period that is already saved",
                       "zh": "这些日期与已保存的外出时间重叠"},
    "error.escalation_closed": {"en": "This case is already closed", "zh": "这个个案已经结案"},
    "error.family_prompt_expired": {
        "en": "This question is no longer active. Your reply was not saved. Please contact the centre.",
        "zh": "此询问已失效，回复未保存。请联系中心。"},
    "error.outcome_required": {"en": "Choose how this case ended: {outcomes}", "zh": "请选择个案的结果：{outcomes}"},
    "error.already_done": {"en": "This call-back is already marked done", "zh": "这个回电已经标记为完成"},
    "error.invalid_volunteer": {"en": "Choose a volunteer of this centre", "zh": "请选择本中心的义工"},
    "error.task_not_assignable": {"en": "This task is already finished", "zh": "这个任务已经结束"},
    "error.task_not_open": {"en": "This task is no longer waiting for you", "zh": "这个任务已经不需要您处理了"},
    "error.note_required": {"en": "Say what you found", "zh": "请说明您看到的情况"},
    "error.task_reason_required": {"en": "Say why the task could not be completed", "zh": "请说明任务未能完成的原因"},
    "error.order_closed": {"en": "Orders for {meal} have closed", "zh": "{meal}已停止订餐"},
    "error.order_not_cancellable": {"en": "This order can no longer be cancelled", "zh": "这个订单已经不能取消"},
    "error.credit_exceeded": {"en": "This is more than the meal credit left this week",
                              "zh": "这超出了您本周剩下的餐费额度"},
    "error.already_ordered": {"en": "You have already ordered {meal} today", "zh": "您今天已经订了{meal}"},
    "error.centre_not_nearby": {"en": "Choose one of the hawker centres near your home",
                                "zh": "请选择您家附近的小贩中心"},
    "error.hawker_directory_unavailable": {"en": "The hawker directory is not available right now",
                                           "zh": "小贩中心目录暂时无法使用"},
    "error.bad_quantity": {"en": "Quantity must be at least 1", "zh": "数量至少是 1"},
    "error.expiry_required": {"en": "Food needs an expiry date", "zh": "食品需要填写到期日"},
    "error.short_shelf_life": {"en": "Food needs at least {days} days of shelf life",
                               "zh": "食品送交时，离到期日至少要有 {days} 天"},
    "error.appliance_must_be_new": {"en": "Appliances must be new", "zh": "电器必须是全新的"},
    "error.unknown_category": {"en": "Choose one of the listed categories", "zh": "请从列出的类别中选择一个"},
    "error.drop_off_in_past": {"en": "The drop-off date cannot be in the past", "zh": "送交日期不能早于今天"},
    "error.pledge_not_pending": {"en": "This pledge has already been dealt with", "zh": "这项认捐已经处理过了"},
    "error.receive_quantity": {"en": "Count between 1 and {qty}", "zh": "请输入 1 到 {qty} 之间的数量"},
    "error.over_monthly_limit": {"en": "You can ask for {limit} {category} a month",
                                 "zh": "您每月最多可以申请 {limit} 件{category}"},
    "error.not_allocated": {"en": "Only a request that is ready can be marked collected",
                            "zh": "只有已备好的申请才能标记为已自取"},
    "error.write_off_reason_required": {"en": "Say why the stock is written off", "zh": "请说明报废这批库存的原因"},
    "error.write_off_quantity": {"en": "Write off between 1 and {qty}", "zh": "报废数量必须在 1 到 {qty} 之间"},

    # --- messages (SMS and in-app) -----------------------------------------------------------------------------
    "notice.family_missed": {
        "en": "DailyHello: {name} has not checked in today. Please reply in the app once you have reached them.",
        "zh": "DailyHello：{name} 今天未报平安。联系上后，请在应用里回复。"},
    "notice.centre_missed_family": {
        "en": "{name} has not checked in today and their family has not confirmed they are safe. Please follow up.",
        "zh": "{name} 今天未报平安，家属也还没有确认平安。请跟进。"},
    "notice.centre_missed_no_family": {
        "en": "{name} has not checked in today and has no family contact. Please follow up.",
        "zh": "{name} 今天未报平安，而且没有家属联系人。请跟进。"},
    "notice.centre_missed_earlier_day": {
        "en": "{name} did not check in on {day} and no one was alerted that day. Please follow up.",
        "zh": "{name} {day}未报平安，当天没有通知任何人。请跟进。"},
    "notice.new_task": {"en": "{kind} for {name}. See My tasks for the address.",
                        "zh": "已为您安排{kind}任务，服务对象是 {name}。地址见「我的任务」。"},
    "notice.new_task_by_today": {"en": "{kind} for {name} by {time} today. See My tasks for the address.",
                                 "zh": "请在今天 {time} 前完成 {name} 的{kind}任务。地址见「我的任务」。"},
    "notice.new_task_by_day": {"en": "{kind} for {name} by {time} on {day}. See My tasks for the address.",
                               "zh": "请在 {day} {time} 前完成 {name} 的{kind}任务。地址见「我的任务」。"},
    "notice.legacy_assignment": {"en": "Task assigned. See My tasks for current assignments.",
                                 "zh": "已收到任务分配通知。请到「我的任务」查看当前任务。"},
    "notice.visit_cancelled": {"en": "Visit to {name} is cancelled: {reason}.", "zh": "{name} 的探访已取消：{reason}。"},
    "notice.meal_cancelled": {"en": "Meal delivery for {name} is cancelled: the order was cancelled.",
                              "zh": "{name} 的送餐已取消：订单已取消。"},
    "notice.task_failed": {"en": "Task not completed: {kind} for {who}: {reason}",
                           "zh": "任务未完成：{who} 的{kind}任务：{reason}"},

    # --- 422 validation: the sentences of the custom validators in schemas.py (matched on their English) ---------
    "validation.value.phone": {"en": "Phone must be +65 followed by 8 digits", "zh": "手机号码必须是 +65 加 8 位数字"},
    "validation.value.name_required": {"en": "Name is required", "zh": "请填写姓名"},
    "validation.value.window": {"en": "The check-in window must end after it starts",
                                "zh": "报平安时段的结束时间必须晚于开始时间"},
    "validation.value.not_null": {"en": "{field} cannot be null", "zh": "{field} 不能为空"},
    "validation.email": {"en": "value is not a valid email address", "zh": "请输入有效的电邮地址"},
    # --- 422 validation: one phrase per pydantic error type; the English is pydantic's own and is not used ------
    "validation.type.missing": {"en": "Field required", "zh": "此项必填"},
    "validation.type.string_too_short": {"en": "String should have at least {min_length} characters",
                                         "zh": "至少需要 {min_length} 个字符"},
    "validation.type.string_too_long": {"en": "String should have at most {max_length} characters",
                                        "zh": "最多只能有 {max_length} 个字符"},
    "validation.type.string_pattern_mismatch": {"en": "String should match the expected pattern",
                                                "zh": "格式不正确"},
    "validation.type.int_parsing": {"en": "Input should be a valid integer", "zh": "请输入整数"},
    "validation.type.float_parsing": {"en": "Input should be a valid number", "zh": "请输入数字"},
    "validation.type.greater_than_equal": {"en": "Input should be greater than or equal to {ge}",
                                           "zh": "不能小于 {ge}"},
    "validation.type.less_than_equal": {"en": "Input should be less than or equal to {le}", "zh": "不能大于 {le}"},
    "validation.type.literal_error": {"en": "Input should be {expected}", "zh": "请选择以下其中一项：{expected}"},
    "validation.type.date_from_datetime_parsing": {"en": "Input should be a valid date", "zh": "请输入有效的日期"},
    "validation.type.time_parsing": {"en": "Input should be in a valid time format", "zh": "请输入有效的时间"},
}
