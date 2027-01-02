import json
import math
import re
import zlib
from typing import Any

from pydantic import ValidationError

from app.agent.failures import NO_ANSWER
from app.study.schemas import (
    MAX_BAR_ITEMS,
    MAX_CHARTS,
    MAX_HIGHLIGHTS,
    MAX_TABLE_HEADERS,
    MAX_TABLE_ROWS,
    MAX_TREND_POINTS,
    StudyReport,
    StudyReviewRequest,
)

MAX_SCAN_CHARS = 200_000
VALID_SUFFICIENCY = {"sufficient", "limited", "insufficient"}
SUFFICIENCY_ALIASES = {
    "sufficient": "sufficient",
    "rich": "sufficient",
    "high": "sufficient",
    "good": "sufficient",
    "strong": "sufficient",
    "limited": "limited",
    "moderate": "limited",
    "sparse": "limited",
    "partial": "limited",
    "low": "limited",
    "thin": "limited",
    "insufficient": "insufficient",
    "empty": "insufficient",
    "none": "insufficient",
    "minimal": "insufficient",
}
CHART_KIND_ALIASES = {
    "bar": "bar",
    "bars": "bar",
    "horizontal_bar": "bar",
    "stacked_bar": "stacked_bar",
    "stackedbar": "stacked_bar",
    "stacked-bar": "stacked_bar",
    "trend": "trend",
    "line": "trend",
    "area": "trend",
    "columns": "columns",
    "table": "columns",
}
UNIT_ALIASES = {
    "percent": "%",
    "percentage": "%",
    "pct": "%",
    "%": "%",
    "minute": "min",
    "minutes": "min",
    "mins": "min",
    "min": "min",
    "m": "min",
    "hour": "h",
    "hours": "h",
    "hrs": "h",
    "hr": "h",
    "h": "h",
    "count": "sessions",
    "session": "sessions",
    "sessions": "sessions",
    "day": "days",
    "days": "days",
}
VALID_CATEGORIES = {"strength", "pattern", "warning", "experiment"}
VALID_TONES = {"accent", "studied", "warning", "danger"}
GENERIC_AUTHORS = {"innki", "innki study guide", "study guide", "ai", "assistant", "unknown"}
DEFAULT_QUOTE_LEAD = "But remember..."
DEFAULT_QUOTE_TEXT = "We are what we repeatedly do. Excellence, then, is not an act, but a habit."
DEFAULT_QUOTE_AUTHOR = "Will Durant"
FENCE_PATTERN = re.compile(r"```(?:json)?\s*(.*?)\s*```", re.DOTALL | re.IGNORECASE)
_LONE_BACKSLASH = re.compile(r'(\\["\\/bfnrt]|\\u[0-9a-fA-F]{4})|\\')
_NUMERIC_STRING = re.compile(
    r"^\s*([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*"
    r"(?:%|percent|pct|min|mins|minutes|h|hr|hrs|hours|sessions|session|days|day)?\s*$",
    re.IGNORECASE,
)
_REPORT_SCORE_KEYS = {
    "title": 4,
    "profileOverview": 4,
    "highlights": 4,
    "dataSufficiency": 2,
    "charts": 2,
    "closingQuote": 2,
    "comparisonToPrevious": 1,
}

QUOTE_BANK: dict[str, tuple[tuple[str, str], ...]] = {
    "consistency": (
        (
            "We are what we repeatedly do. Excellence, then, is not an act, but a habit.",
            "Will Durant",
        ),
        (
            "Success is the sum of small efforts, repeated day in and day out.",
            "Robert Collier",
        ),
        (
            "It is not that we have a short time to live, but that we waste a lot of it.",
            "Seneca",
        ),
        (
            "It does not matter how slowly you go as long as you do not stop.",
            "Confucius",
        ),
        (
            "You do not rise to the level of your goals. You fall to the level of your systems.",
            "James Clear",
        ),
        ("Well begun is half done.", "Aristotle"),
        (
            "Dripping water hollows out stone, not through force but through persistence.",
            "Ovid",
        ),
    ),
    "planning_optimism": (
        ("Plans are nothing; planning is everything.", "Dwight D. Eisenhower"),
        ("By failing to prepare, you are preparing to fail.", "Benjamin Franklin"),
        ("A goal without a plan is just a wish.", "Antoine de Saint-Exupery"),
        (
            "Nothing in life is as important as you think it is, while you are thinking about it.",
            "Daniel Kahneman",
        ),
        ("What gets measured gets managed.", "Peter Drucker"),
        (
            "If one does not know to which port one is sailing, no wind is favorable.",
            "Seneca",
        ),
        (
            "Planning is bringing the future into the present so that you can do "
            "something about it now.",
            "Alan Lakein",
        ),
    ),
    "avoidance": (
        (
            "The impediment to action advances action. What stands in the way becomes the way.",
            "Marcus Aurelius",
        ),
        ("The secret of getting ahead is getting started.", "Mark Twain"),
        ("We suffer more often in imagination than in reality.", "Seneca"),
        (
            "You gain strength, courage, and confidence by every experience in which you "
            "really stop to look fear in the face.",
            "Eleanor Roosevelt",
        ),
        ("Do the thing you fear and the death of fear is certain.", "Ralph Waldo Emerson"),
        (
            "How long are you going to wait before you demand the best for yourself?",
            "Epictetus",
        ),
        (
            "Knowing is not enough; we must apply. Willing is not enough; we must do.",
            "Johann Wolfgang von Goethe",
        ),
    ),
    "breaks": (
        (
            "The mind must be given relaxation; it will rise improved and sharper "
            "after a good break.",
            "Seneca",
        ),
        (
            "Almost everything will work again if you unplug it for a few minutes, including you.",
            "Anne Lamott",
        ),
        ("Take rest; a field that has rested gives a bountiful crop.", "Ovid"),
        (
            "All of humanity's problems stem from man's inability to sit quietly in a room alone.",
            "Blaise Pascal",
        ),
        (
            "Every now and then go away, have a little relaxation, for when you come back "
            "to your work your judgment will be surer.",
            "Leonardo da Vinci",
        ),
        (
            "Rest is not idleness, and to lie sometimes on the grass under trees on a "
            "summer's day is by no means a waste of time.",
            "John Lubbock",
        ),
        (
            "The best moments in our lives are not the passive, receptive, relaxing times, "
            "but when body or mind is stretched to its limits.",
            "Mihaly Csikszentmihalyi",
        ),
    ),
    "night_fatigue": (
        (
            "Early to bed and early to rise makes a man healthy, wealthy, and wise.",
            "Benjamin Franklin",
        ),
        (
            "Sleep is that golden chain that ties health and our bodies together.",
            "Thomas Dekker",
        ),
        (
            "Sleep is the single most effective thing we can do to reset our brain and "
            "body health each day.",
            "Matthew Walker",
        ),
        ("A mind anxious about the future is miserable.", "Seneca"),
        (
            "When you arise in the morning, think of what a precious privilege it is to be alive.",
            "Marcus Aurelius",
        ),
        (
            "Weariness can snore upon the flint, when resty sloth finds the down pillow hard.",
            "William Shakespeare",
        ),
        ("A wise man will make more opportunities than he finds.", "Francis Bacon"),
    ),
    "momentum": (
        (
            "If I have seen further, it is by standing on the shoulders of giants.",
            "Isaac Newton",
        ),
        ("A journey of a thousand miles begins with a single step.", "Lao Tzu"),
        ("Give me a place to stand, and I shall move the earth.", "Archimedes"),
        ("Nothing will work unless you do.", "Maya Angelou"),
        (
            "Do not let what you cannot do interfere with what you can do.",
            "John Wooden",
        ),
        (
            "Nothing in life is to be feared, it is only to be understood.",
            "Marie Curie",
        ),
        (
            "Perfection is not attainable, but if we chase perfection we can catch excellence.",
            "Vince Lombardi",
        ),
    ),
    "fresh_start": (
        (
            "Never let the future disturb you. You will meet it, if you have to, with the "
            "same weapons of reason which today arm you against the present.",
            "Marcus Aurelius",
        ),
        (
            "Though no one can go back and make a brand new start, anyone can start from "
            "now and make a brand new ending.",
            "Carl Bard",
        ),
        (
            "Write it on your heart that every day is the best day in the year.",
            "Ralph Waldo Emerson",
        ),
        (
            "Courage doesn't always roar. Sometimes courage is the quiet voice at the end "
            "of the day saying, 'I will try again tomorrow.'",
            "Mary Anne Radmacher",
        ),
        (
            "Ever tried. Ever failed. No matter. Try again. Fail again. Fail better.",
            "Samuel Beckett",
        ),
        (
            "I have not failed. I've just found 10,000 ways that won't work.",
            "Thomas Edison",
        ),
        (
            "Do what you can, with what you have, where you are.",
            "Theodore Roosevelt",
        ),
    ),
}

_VERIFIED_QUOTES: dict[tuple[str, str], tuple[str, str]] = {
    (" ".join(quote.lower().split()), " ".join(author.lower().split())): (quote, author)
    for entries in QUOTE_BANK.values()
    for quote, author in entries
}


class ReportParseError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def _candidate_objects(text: str) -> list[dict[str, Any]]:
    stripped = text.strip()
    if not stripped:
        return []
    candidates: list[dict[str, Any]] = []
    direct = _try_load_object(stripped)
    if direct is not None:
        candidates.append(direct)
    for match in FENCE_PATTERN.finditer(stripped):
        fenced = _try_load_object(match.group(1).strip())
        if fenced is not None:
            candidates.append(fenced)
    if not candidates or max(_score_candidate(c) for c in candidates) < 8:
        candidates.extend(_scan_all_objects(stripped))
    return sorted(candidates, key=lambda item: (_score_candidate(item), len(item)), reverse=True)


def extract_json_object(text: str) -> dict[str, Any] | None:
    candidates = _candidate_objects(text)
    return candidates[0] if candidates else None


def _build_report(raw: dict[str, Any], request: StudyReviewRequest) -> StudyReport:
    source = raw.get("report") if isinstance(raw.get("report"), dict) else raw
    title = _clip(source.get("title"), 160)
    overview = _clip(source.get("profileOverview"), 2500)
    if not title or not overview:
        raise ReportParseError(
            "invalid_response",
            "The AI review was incomplete. Please try again.",
        )
    highlights = _sanitize_highlights(source.get("highlights"))
    if not highlights:
        raise ReportParseError(
            "invalid_response",
            "The AI review omitted study insights. Please try again.",
        )
    sufficiency = _sufficiency(source.get("dataSufficiency") or source.get("dataQuality"))
    notice = None if sufficiency == "sufficient" else _clip(source.get("dataNotice"), 600)
    comparison = (
        _sanitize_comparison(source.get("comparisonToPrevious"))
        if request.previous_reports
        else None
    )
    charts = _sanitize_charts(source.get("charts"))
    if not charts:
        charts = fallback_charts(request.analytics)
    quote_seed = f"{request.range_label}|{title}"
    payload = {
        "title": title,
        "dataSufficiency": sufficiency,
        "dataNotice": notice,
        "profileOverview": overview,
        "comparisonToPrevious": comparison,
        "highlights": highlights,
        "charts": charts[:MAX_CHARTS],
        "closingQuote": _sanitize_quote(source.get("closingQuote"), quote_seed),
    }
    try:
        return StudyReport.model_validate(payload)
    except (ValidationError, ValueError, TypeError) as error:
        raise ReportParseError(
            "invalid_response",
            "The AI returned a malformed review. Please try again.",
        ) from error


def parse_report(text: str, request: StudyReviewRequest) -> StudyReport:
    if not text.strip():
        raise ReportParseError(NO_ANSWER.code, NO_ANSWER.message)
    candidates = _candidate_objects(text)
    if not candidates:
        raise ReportParseError(
            "invalid_response",
            "The AI returned an unreadable review format. Please try again.",
        )
    first_error: ReportParseError | None = None
    for candidate in candidates:
        try:
            return _build_report(candidate, request)
        except ReportParseError as error:
            if first_error is None:
                first_error = error
    assert first_error is not None
    raise first_error


def fallback_charts(analytics: dict[str, Any]) -> list[dict[str, Any]]:
    charts: list[dict[str, Any]] = []
    subjects_chart = _subjects_chart(analytics.get("subjects"))
    if subjects_chart is not None:
        charts.append(subjects_chart)
    for candidate in (
        _plans_chart(analytics.get("plans")),
        _time_of_day_chart(analytics.get("timeOfDay")),
        _hours_chart(analytics.get("hours")),
        _days_chart(analytics.get("daysOfWeek")),
    ):
        if len(charts) >= 2:
            break
        if candidate is not None:
            charts.append(candidate)
    return charts[:2]


def _score_candidate(candidate: dict[str, Any]) -> int:
    source = candidate.get("report") if isinstance(candidate.get("report"), dict) else candidate
    score = 0
    for key, weight in _REPORT_SCORE_KEYS.items():
        val = source.get(key)
        if val is not None and val != "" and val != []:
            score += weight
    return score


def _has_usable_report_fields(candidate: dict[str, Any]) -> bool:
    source = candidate.get("report") if isinstance(candidate.get("report"), dict) else candidate
    return bool(
        _clip(source.get("title"), 160)
        and _clip(source.get("profileOverview"), 2500)
        and _sanitize_highlights(source.get("highlights"))
    )


def _strip_trailing_commas(text: str) -> str:
    out: list[str] = []
    in_string = False
    escaped = False
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        if in_string:
            out.append(ch)
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == '"':
                in_string = False
            i += 1
            continue
        if ch == '"':
            in_string = True
            out.append(ch)
            i += 1
            continue
        if ch == ",":
            j = i + 1
            while j < n and text[j] in " \t\r\n":
                j += 1
            if j < n and text[j] in "}]":
                i += 1
                continue
        out.append(ch)
        i += 1
    return "".join(out)


def _repair_json(text: str) -> str:
    repaired = _strip_trailing_commas(text)
    return _LONE_BACKSLASH.sub(lambda match: match[1] or r"\\", repaired)


def _try_load_object(text: str) -> dict[str, Any] | None:
    try:
        value = json.loads(text)
        if isinstance(value, dict):
            return value
    except (ValueError, TypeError):
        pass
    try:
        value = json.loads(_repair_json(text), strict=False)
    except (ValueError, TypeError):
        return None
    return value if isinstance(value, dict) else None


def _scan_all_objects(text: str) -> list[dict[str, Any]]:
    limit = min(len(text), MAX_SCAN_CHARS)
    found: list[dict[str, Any]] = []
    stack: list[int] = []
    in_string = False
    escaped = False
    for index in range(limit):
        char = text[index]
        if in_string:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == '"':
                in_string = False
            continue
        if char == '"':
            in_string = True
        elif char == "{":
            stack.append(index)
        elif char == "}" and stack:
            start = stack.pop()
            parsed = _try_load_object(text[start : index + 1])
            if parsed is not None:
                found.append(parsed)
                if _has_usable_report_fields(parsed):
                    break
    return found


def _sufficiency(value: Any) -> str:
    text = value.strip().lower() if isinstance(value, str) else ""
    return SUFFICIENCY_ALIASES.get(text, "limited")


def _normalize_chart_kind(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    key = value.strip().lower().replace(" ", "_")
    return CHART_KIND_ALIASES.get(key)


def _normalize_unit(value: Any) -> str | None:
    clipped = _clip(value, 32)
    if not clipped:
        return None
    return UNIT_ALIASES.get(clipped.lower(), clipped)


def _sanitize_comparison(value: Any) -> dict[str, Any] | None:
    if not isinstance(value, dict):
        return None
    summary = _clip(value.get("summary"), 2000)
    if not summary:
        return None
    return {
        "summary": summary,
        "improved": _string_list(value.get("improved"), 10, 400),
        "worsening": _string_list(value.get("worsening"), 10, 400),
        "steady": _string_list(value.get("steady"), 10, 400),
    }


def _sanitize_highlights(value: Any) -> list[dict[str, Any]]:
    if not isinstance(value, list):
        return []
    result: list[dict[str, Any]] = []
    for item in value:
        if not isinstance(item, dict):
            continue
        raw_cat = item.get("category")
        category = raw_cat.strip().lower() if isinstance(raw_cat, str) else ""
        if category not in VALID_CATEGORIES:
            category = "pattern"
        title = _clip(item.get("title"), 160)
        evidence = _clip(item.get("evidence"), 400)
        detail = _clip(item.get("detail"), 1200)
        action = _clip(item.get("action"), 600)
        if not (title and evidence and detail and action):
            continue
        result.append(
            {
                "category": category,
                "title": title,
                "evidence": evidence,
                "detail": detail,
                "action": action,
            }
        )
        if len(result) >= MAX_HIGHLIGHTS:
            break
    return result


def _sanitize_charts(value: Any) -> list[dict[str, Any]]:
    if not isinstance(value, list):
        return []
    charts: list[dict[str, Any]] = []
    for raw in value:
        chart = _sanitize_chart(raw)
        if chart is not None:
            charts.append(chart)
        if len(charts) >= MAX_CHARTS:
            break
    return charts


def _sanitize_chart(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    kind = _normalize_chart_kind(raw.get("kind"))
    title = _clip(raw.get("title"), 120)
    if not kind or not title:
        return None
    subtitle = _clip(raw.get("subtitle"), 200)
    unit = _normalize_unit(raw.get("unit"))
    base: dict[str, Any] = {"kind": kind, "title": title}
    if subtitle:
        base["subtitle"] = subtitle
    if kind == "bar":
        if unit:
            base["unit"] = unit
        items = _bar_items(raw.get("items"))
        return {**base, "items": items} if items else None
    if kind == "stacked_bar":
        if unit:
            base["unit"] = unit
        series = raw.get("series")
        items = _stacked_items(raw.get("items"))
        if not isinstance(series, list) or len(series) != 2 or not items:
            return None
        names = [_clip(series[0], 60), _clip(series[1], 60)]
        if not all(names):
            return None
        return {**base, "series": names, "items": items}
    if kind == "trend":
        if unit:
            base["unit"] = unit
        points = _trend_points(raw.get("points"))
        return {**base, "points": points} if points else None
    if kind == "columns":
        headers = _string_list(raw.get("headers"), MAX_TABLE_HEADERS, 60)
        rows = _table_rows(raw.get("rows"), len(headers))
        return {**base, "headers": headers, "rows": rows} if headers and rows else None
    return None


def _bar_items(raw: Any) -> list[dict[str, Any]]:
    if not isinstance(raw, list):
        return []
    items: list[dict[str, Any]] = []
    for entry in raw:
        if not isinstance(entry, dict):
            continue
        label = _clip(entry.get("label"), 80)
        value = _nonneg_number(entry.get("value"))
        if not label or value is None:
            continue
        item: dict[str, Any] = {"label": label, "value": value}
        detail = _clip(entry.get("detail"), 200)
        if detail:
            item["detail"] = detail
        tone = entry.get("tone")
        if isinstance(tone, str) and tone in VALID_TONES:
            item["tone"] = tone
        items.append(item)
        if len(items) >= MAX_BAR_ITEMS:
            break
    return items


def _stacked_items(raw: Any) -> list[dict[str, Any]]:
    if not isinstance(raw, list):
        return []
    items: list[dict[str, Any]] = []
    for entry in raw:
        if not isinstance(entry, dict):
            continue
        label = _clip(entry.get("label"), 80)
        primary = _nonneg_number(entry.get("primary"))
        secondary = _nonneg_number(entry.get("secondary"))
        if not label or primary is None or secondary is None:
            continue
        items.append({"label": label, "primary": primary, "secondary": secondary})
        if len(items) >= MAX_BAR_ITEMS:
            break
    return items


def _trend_points(raw: Any) -> list[dict[str, Any]]:
    if not isinstance(raw, list):
        return []
    points: list[dict[str, Any]] = []
    for entry in raw:
        if not isinstance(entry, dict):
            continue
        label = _clip(entry.get("label"), 80)
        value = _nonneg_number(entry.get("value"))
        if not label or value is None:
            continue
        points.append({"label": label, "value": value})
        if len(points) >= MAX_TREND_POINTS:
            break
    return points


def _table_rows(raw: Any, width: int) -> list[list[str]]:
    if not isinstance(raw, list) or width <= 0:
        return []
    rows: list[list[str]] = []
    for entry in raw:
        if not isinstance(entry, list) or len(entry) != width:
            continue
        rows.append([_cell_text(cell, 160) for cell in entry])
        if len(rows) >= MAX_TABLE_ROWS:
            break
    return rows


def _cell_text(value: Any, limit: int) -> str:
    if isinstance(value, bool):
        return str(value)
    if isinstance(value, int):
        return str(value)[:limit]
    if isinstance(value, float):
        if not math.isfinite(value):
            return ""
        text = str(int(value)) if value.is_integer() else str(round(value, 2))
        return text[:limit]
    return _clip(value, limit) or ""


def _pick_theme_quote(theme: str, seed: str) -> tuple[str, str]:
    entries = QUOTE_BANK[theme]
    index = zlib.crc32(f"{theme}:{seed}".encode()) % len(entries)
    return entries[index]


def _sanitize_quote(value: Any, seed: str = "") -> dict[str, str]:
    if not isinstance(value, dict):
        return {
            "leadIn": DEFAULT_QUOTE_LEAD,
            "quote": DEFAULT_QUOTE_TEXT,
            "author": DEFAULT_QUOTE_AUTHOR,
        }
    lead = _clip(value.get("leadIn"), 160) or DEFAULT_QUOTE_LEAD
    raw_theme = value.get("theme")
    theme = (
        raw_theme.strip().lower().replace("-", "_").replace(" ", "_")
        if isinstance(raw_theme, str)
        else ""
    )
    if theme in QUOTE_BANK:
        quote, author = _pick_theme_quote(theme, seed)
        return {"leadIn": lead, "quote": quote, "author": author}
    quote = _clip(value.get("quote"), 600)
    author = _clip(value.get("author"), 120)
    if quote and author and author.lower() not in GENERIC_AUTHORS:
        key = (" ".join(quote.lower().split()), " ".join(author.lower().split()))
        if verified := _VERIFIED_QUOTES.get(key):
            return {"leadIn": lead, "quote": verified[0], "author": verified[1]}
    return {
        "leadIn": lead,
        "quote": DEFAULT_QUOTE_TEXT,
        "author": DEFAULT_QUOTE_AUTHOR,
    }


def _subjects_chart(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, list):
        return None
    items: list[dict[str, Any]] = []
    for entry in raw:
        if not isinstance(entry, dict):
            continue
        label = _clip(entry.get("name") or entry.get("label") or entry.get("subject"), 80)
        value = _nonneg_number(entry.get("focusMinutes"))
        if value is None:
            value = _nonneg_number(entry.get("followThroughPct"))
        if not label or value is None or value == 0:
            continue
        items.append({"label": label, "value": round(value, 1)})
        if len(items) >= MAX_BAR_ITEMS:
            break
    if not items:
        return None
    return {
        "kind": "bar",
        "title": "Focus by subject",
        "unit": "min",
        "items": items,
    }


def _plans_chart(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, list):
        return None
    for field, unit in (
        ("avgCompletionPct", "%"),
        ("keptPct", "%"),
        ("sessionCount", "sessions"),
        ("count", "sessions"),
    ):
        items: list[dict[str, Any]] = []
        for entry in raw:
            if not isinstance(entry, dict):
                continue
            label = _clip(entry.get("label") or entry.get("plan"), 80)
            value = _nonneg_number(entry.get(field))
            if not label or value is None or value == 0:
                continue
            items.append({"label": label, "value": round(value, 1), "tone": "studied"})
            if len(items) >= MAX_BAR_ITEMS:
                break
        if items:
            return {"kind": "bar", "title": "Study plans", "unit": unit, "items": items}
    return None


def _time_of_day_chart(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, list):
        return None
    items: list[dict[str, Any]] = []
    for entry in raw:
        if not isinstance(entry, dict):
            continue
        label = _clip(entry.get("label") or entry.get("slot"), 80)
        value = _nonneg_number(entry.get("focusMinutes"))
        if not label or value is None or value == 0:
            continue
        items.append({"label": label, "value": round(value, 1), "tone": "accent"})
        if len(items) >= MAX_BAR_ITEMS:
            break
    if not items:
        return None
    return {"kind": "bar", "title": "Focus by time of day", "unit": "min", "items": items}


def _hours_chart(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, list):
        return None
    points: list[dict[str, Any]] = []
    for entry in raw:
        if not isinstance(entry, dict):
            continue
        label = _clip(entry.get("label"), 80)
        if not label and isinstance(entry.get("hour"), int) and not isinstance(entry["hour"], bool):
            label = f"{entry['hour']:02d}:00"
        value = _nonneg_number(entry.get("focusMinutes"))
        if not label or value is None:
            continue
        points.append({"label": label, "value": round(value, 1)})
        if len(points) >= MAX_TREND_POINTS:
            break
    return (
        {"kind": "trend", "title": "Focus across the day", "unit": "min", "points": points}
        if points
        else None
    )


def _days_chart(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, list):
        return None
    items: list[dict[str, Any]] = []
    for entry in raw:
        if not isinstance(entry, dict):
            continue
        label = _clip(entry.get("label") or entry.get("day"), 80)
        value = _nonneg_number(entry.get("focusMinutes"))
        if not label or value is None or value == 0:
            continue
        items.append({"label": label, "value": round(value, 1)})
        if len(items) >= MAX_BAR_ITEMS:
            break
    if not items:
        return None
    return {"kind": "bar", "title": "Focus by day of week", "unit": "min", "items": items}


def _clip(value: Any, limit: int) -> str | None:
    if not isinstance(value, str):
        return None
    cleaned = " ".join(value.split())
    if not cleaned:
        return None
    return cleaned[:limit]


def _string_list(value: Any, max_items: int, max_len: int) -> list[str]:
    if not isinstance(value, list):
        return []
    result: list[str] = []
    for item in value:
        cleaned = _clip(item, max_len)
        if cleaned:
            result.append(cleaned)
        if len(result) >= max_items:
            break
    return result


def _nonneg_number(value: Any) -> float | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int | float):
        number = float(value)
    elif isinstance(value, str):
        match = _NUMERIC_STRING.match(value)
        if not match:
            return None
        try:
            number = float(match.group(1).replace(",", ""))
        except ValueError:
            return None
    else:
        return None
    if not math.isfinite(number) or number < 0:
        return None
    return number
