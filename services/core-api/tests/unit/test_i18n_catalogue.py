"""The sentence catalogue: complete in both languages, and the only place the server writes a sentence."""

import ast
import re
import string
from datetime import date
from pathlib import Path

from app import errors
from app.i18n import CATALOGUE, render, text, tidy_chinese

APP = Path(__file__).resolve().parents[2] / "app"
_CJK = re.compile(r"[一-鿿]")


def _placeholders(template: str) -> set[str]:
    return {name for _, name, _, _ in string.Formatter().parse(template) if name}


def test_catalogue_is_complete():
    assert CATALOGUE
    for key, versions in CATALOGUE.items():
        assert set(versions) == {"en", "zh"}, key
        assert versions["en"].strip() and versions["zh"].strip(), key
        assert _placeholders(versions["en"]) == _placeholders(versions["zh"]), key
        assert _CJK.search(versions["zh"]), key


def test_a_date_and_a_nested_word_render_in_each_language():
    notice = text("notice.centre_missed_earlier_day", name="Mdm Tan", day=date(2026, 11, 27))
    assert render(notice, "en") == "Mdm Tan did not check in on Fri 27 Nov and no one was alerted that day. " \
                                   "Please follow up."
    assert "11月27日（周五）" in render(notice, "zh")
    closed = text("error.order_closed", meal=text("meal.lunch"))
    assert (render(closed, "en"), render(closed, "zh")) == ("Orders for lunch have closed", "午餐已停止订餐")
    assert render("plain words", "zh") == "plain words"


def _domain_error_names() -> set[str]:
    return {name for name, value in vars(errors).items()
            if isinstance(value, type) and issubclass(value, errors.DomainError)}


def _is_sentence(node: ast.AST) -> bool:
    if isinstance(node, ast.JoinedStr):
        return True
    return isinstance(node, ast.Constant) and isinstance(node.value, str) and node.value != ""


def test_no_sentence_is_written_outside_the_catalogue():
    names = _domain_error_names()
    found = []
    for path in sorted(APP.rglob("*.py")):
        rel = path.relative_to(APP)
        if rel.as_posix() == "i18n.py" or rel.parts[0] == "seed":
            continue
        for node in ast.walk(ast.parse(path.read_text(), str(path))):
            if isinstance(node, ast.Raise) and isinstance(node.exc, ast.Call):
                call = node.exc
                if isinstance(call.func, ast.Name) and call.func.id in names:
                    message = call.args[1] if len(call.args) > 1 else next(
                        (k.value for k in call.keywords if k.arg == "message"), None)
                    if message is not None and _is_sentence(message):
                        found.append(f"{rel}:{node.lineno} raise {call.func.id}")
            if isinstance(node, ast.Call) and getattr(node.func, "id", getattr(node.func, "attr", None)) == \
                    "send_message":
                body = node.args[3] if len(node.args) > 3 else next(
                    (k.value for k in node.keywords if k.arg == "body"), None)
                if body is not None and _is_sentence(body):
                    found.append(f"{rel}:{node.lineno} send_message")
    assert found == []


_WORDS = re.compile(r"[A-Za-z]+ [A-Za-z]+")
_LOGGERS = {"log", "logger", "logging"}
MARKER = "# i18n-ok"  # on a line whose words no person reads (an SQL fragment, a machine value), with the reason


def _as_written(node: ast.AST) -> str:
    """A string literal as it reads, with each f-string placeholder standing in as one word."""
    if isinstance(node, ast.JoinedStr):
        return "".join(v.value if isinstance(v, ast.Constant) else "x" for v in node.values)
    return node.value


def _exempt_nodes(tree: ast.AST) -> set[int]:
    """Strings that are not words for a reader: catalogue calls, docstrings, log lines, audit records, and the
    pieces of an f-string (the f-string itself is checked whole)."""
    exempt: set[int] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.JoinedStr):
            exempt |= {id(n) for v in node.values for n in ast.walk(v)}
        if isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant):
            exempt.add(id(node.value))  # a docstring
        if isinstance(node, ast.Call):
            func = node.func
            name = func.id if isinstance(func, ast.Name) else func.attr if isinstance(func, ast.Attribute) else ""
            owner = func.value.id if isinstance(func, ast.Attribute) and isinstance(func.value, ast.Name) else ""
            if name in ("text", "record_audit") or owner in _LOGGERS:
                exempt |= {id(n) for n in ast.walk(node) if n is not node}
    return exempt


def test_no_reader_facing_words_are_built_outside_the_catalogue():
    found = []
    for folder in ("services", "api"):
        for path in sorted((APP / folder).rglob("*.py")):
            source = path.read_text()
            lines = source.splitlines()
            tree = ast.parse(source, str(path))
            exempt = _exempt_nodes(tree)
            for node in ast.walk(tree):
                if id(node) in exempt or not _is_sentence(node) or MARKER in lines[node.lineno - 1]:
                    continue
                if _WORDS.search(_as_written(node)):
                    found.append(f"{folder}/{path.name}:{node.lineno} {_as_written(node)!r}")
    assert found == []


# The same vectors as the frontend's src/i18n/index.test.tsx: one rule for spaces in a Chinese sentence.
TIDY_VECTORS = [
    ("义工会送来 白米（5 公斤）", "义工会送来白米（5 公斤）"),
    ("2 件Walking frame", "2 件 Walking frame"),
    ("在 红山鱼圆面", "在红山鱼圆面"),
    ("来自 Ah Lim Stall，Alpha Hawker Centre", "来自 Ah Lim Stall，Alpha Hawker Centre"),
    ("您申请了 食用油（2 升）", "您申请了食用油（2 升）"),
    ("到 11月30日 为止", "到 11月30日为止"),
    ("2026年12月1日 19:00", "2026年12月1日 19:00"),
    ("11月26日至12月3日", "11月26日至12月3日"),
    ("至少 8 个字符", "至少 8 个字符"),
    ("本周还剩 $21.50", "本周还剩 $21.50"),
    ("Tan Ah Mei 今天未报平安", "Tan Ah Mei 今天未报平安"),
    ("陈美华 今天未报平安", "陈美华今天未报平安"),
    ("11月27日 10:15 至11月29日 18:00", "11月27日 10:15 至 11月29日 18:00"),
    ("预计 12:00 至 13:00 送达", "预计 12:00 至 13:00 送达"),
]


def test_spaces_in_a_chinese_sentence_follow_the_one_rule():
    for before, after in TIDY_VECTORS:
        assert tidy_chinese(before) == after, before


def test_a_filled_in_chinese_name_sits_flush_and_a_latin_one_keeps_one_space():
    assert render(text("meal.lunch"), "zh") == "午餐"
    assert tidy_chinese("陈美华 今天未报平安") == "陈美华今天未报平安"
    assert tidy_chinese("Tan Ah Mei今天未报平安") == "Tan Ah Mei 今天未报平安"


def test_render_sets_a_filled_in_name_flush_or_spaced_by_its_script():
    chinese = text("notice.centre_missed_no_family", name="陈美华")
    latin = text("notice.centre_missed_no_family", name="Mdm Tan")
    assert render(chinese, "zh").startswith("陈美华今天未报平安，")
    assert render(latin, "zh").startswith("Mdm Tan 今天未报平安，")
    assert render(latin, "en").startswith("Mdm Tan has not checked in today")
    dated = text("notice.centre_missed_earlier_day", name="陈美华", day=date(2026, 11, 27))
    assert render(dated, "zh").startswith("陈美华 11月27日（周五）未报平安")
