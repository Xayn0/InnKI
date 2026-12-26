import json
import math
import re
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
VALID_CATEGORIES = {"strength", "pattern", "warning", "experiment"}
VALID_TONES = {"accent", "studied", "warning", "danger"}
GENERIC_AUTHORS = {"innki", "innki study guide", "study guide", "ai", "assistant", "unknown"}
DEFAULT_QUOTE_LEAD = "But remember..."
DEFAULT_QUOTE_TEXT = "We are what we repeatedly do. Excellence, then, is not an act, but a habit."
DEFAULT_QUOTE_AUTHOR = "Will Durant"
FENCE_PATTERN = re.compile(r"```(?:json)?\s*(.*?)\s*```", re.DOTALL | re.IGNORECASE)


class ReportParseError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def extract_json_object(text: str) -> dict[str, Any] | None:
    stripped = text.strip()
    if not stripped:
        return None
    direct = _try_load_object(stripped)
    if direct is not None:
        return direct
    for match in FENCE_PATTERN.finditer(stripped):
        fenced = _try_load_object(match.group(1).strip())
        if fenced is not None:
            return fenced
    return _scan_for_object(stripped)


def parse_report(text: str, request: StudyReviewRequest) -> StudyReport:
    if not text.strip():
        raise ReportParseError(NO_ANSWER.code, NO_ANSWER.message)
    raw = extract_json_object(text)
    if raw is None:
        raise ReportParseError(
            "invalid_response",
            "The AI returned an unreadable review format. Please try again.",
        )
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
    sufficiency = _sufficiency(source.get("dataSufficiency"))
    notice = None if sufficiency == "sufficient" else _clip(source.get("dataNotice"), 600)
    comparison = (
        _sanitize_comparison(source.get("comparisonToPrevious"))
        if request.previous_reports
        else None
    )
    charts = _sanitize_charts(source.get("charts"))
    if not charts:
        charts = fallback_charts(request.analytics)
    payload = {
        "title": title,
        "dataSufficiency": sufficiency,
        "dataNotice": notice,
        "profileOverview": overview,
        "comparisonToPrevious": comparison,
        "highlights": highlights,
        "charts": charts[:MAX_CHARTS],
        "closingQuote": _sanitize_quote(source.get("closingQuote")),
    }
    try:
        return StudyReport.model_validate(payload)
    except (ValidationError, ValueError, TypeError) as error:
        raise ReportParseError(
            "invalid_response",
            "The AI returned a malformed review. Please try again.",
        ) from error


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


def _try_load_object(text: str) -> dict[str, Any] | None:
    try:
        value = json.loads(text)
    except (ValueError, TypeError):
        return None
    return value if isinstance(value, dict) else None


def _scan_for_object(text: str) -> dict[str, Any] | None:
    limit = min(len(text), MAX_SCAN_CHARS)
    for start in range(limit):
        if text[start] != "{":
            continue
        depth = 0
        in_string = False
        escaped = False
        for index in range(start, limit):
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
                depth += 1
            elif char == "}":
                depth -= 1
                if depth == 0:
                    parsed = _try_load_object(text[start : index + 1])
                    if parsed is not None:
                        return parsed
                    break
    return None


def _sufficiency(value: Any) -> str:
    text = value.strip().lower() if isinstance(value, str) else ""
    return text if text in VALID_SUFFICIENCY else "limited"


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
    kind = raw.get("kind")
    title = _clip(raw.get("title"), 120)
    if not isinstance(kind, str) or not title:
        return None
    subtitle = _clip(raw.get("subtitle"), 200)
    unit = _clip(raw.get("unit"), 32)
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
        rows.append([_clip(cell, 160) or "" for cell in entry])
        if len(rows) >= MAX_TABLE_ROWS:
            break
    return rows


def _sanitize_quote(value: Any) -> dict[str, str]:
    if not isinstance(value, dict):
        return {
            "leadIn": DEFAULT_QUOTE_LEAD,
            "quote": DEFAULT_QUOTE_TEXT,
            "author": DEFAULT_QUOTE_AUTHOR,
        }
    lead = _clip(value.get("leadIn"), 160) or DEFAULT_QUOTE_LEAD
    quote = _clip(value.get("quote"), 600)
    author = _clip(value.get("author"), 120)
    if not quote or not author or author.lower() in GENERIC_AUTHORS:
        return {
            "leadIn": lead,
            "quote": DEFAULT_QUOTE_TEXT,
            "author": DEFAULT_QUOTE_AUTHOR,
        }
    return {"leadIn": lead, "quote": quote, "author": author}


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
    items: list[dict[str, Any]] = []
    for entry in raw:
        if not isinstance(entry, dict):
            continue
        label = _clip(entry.get("label") or entry.get("plan"), 80)
        value = _nonneg_number(entry.get("avgCompletionPct"))
        if value is None:
            value = _nonneg_number(entry.get("keptPct"))
        if value is None:
            value = _nonneg_number(entry.get("count"))
        if not label or value is None or value == 0:
            continue
        items.append({"label": label, "value": round(value, 1), "tone": "studied"})
        if len(items) >= MAX_BAR_ITEMS:
            break
    return {"kind": "bar", "title": "Study plans", "items": items} if items else None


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
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    number = float(value)
    if not math.isfinite(number) or number < 0:
        return None
    return number
