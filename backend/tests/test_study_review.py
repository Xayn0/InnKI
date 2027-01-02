import asyncio
import json

import httpx
import pytest

from app.agent.protocol import USER_API_KEY_HEADER, USER_PROVIDER_HEADER
from app.llm.base import LLMError
from app.llm.catalog import CatalogModel, RouteSpec
from app.llm.chain import FallbackChain, Route
from app.llm.types import TextDelta
from app.study.prompts import REVIEW_SYSTEM_PROMPT
from app.study.schemas import StudyReviewRequest, StudyReviewResponse, validate_analytics
from tests.conftest import ClientFactory, FakeGateway, FakeSupabase
from tests.fakes import ScriptedProvider, turn

SAMPLE_ANALYTICS = {
    "dataQuality": "rich",
    "totals": {"focusMinutes": 320, "breakMinutes": 55, "sessionCount": 9},
    "subjects": [
        {
            "name": "Linear Algebra",
            "booked": 5,
            "kept": 5,
            "missed": 0,
            "followThroughPct": 100,
            "focusMinutes": 210,
        },
        {
            "name": "DSA",
            "booked": 4,
            "kept": 1,
            "missed": 3,
            "followThroughPct": 25,
            "focusMinutes": 110,
        },
    ],
    "plans": [
        {"label": "Pomodoro", "count": 6, "keptPct": 83, "avgCompletionPct": 90},
        {"label": "Deep work", "count": 3, "keptPct": 67, "avgCompletionPct": 72},
    ],
    "timeOfDay": [
        {"label": "Morning", "focusMinutes": 60},
        {"label": "Afternoon", "focusMinutes": 220},
        {"label": "Night", "focusMinutes": 40},
    ],
    "hours": [
        {"hour": 15, "focusMinutes": 140},
        {"hour": 22, "focusMinutes": 40},
    ],
    "daysOfWeek": [
        {"label": "Mon", "focusMinutes": 90},
        {"label": "Wed", "focusMinutes": 130},
    ],
}

VALID_REPORT = {
    "title": "Strong 3 PM Linear Algebra, fragile DSA bookings",
    "dataSufficiency": "sufficient",
    "dataNotice": None,
    "profileOverview": (
        "You logged 320 focus minutes across 9 sessions, keeping every Linear Algebra booking "
        "while missing 3 of 4 DSA blocks. Afternoon sessions centered around 3 PM carried your "
        "strongest consistency, and Pomodoro outperformed longer Deep work blocks."
    ),
    "comparisonToPrevious": {
        "summary": "Focus volume rose compared with your earlier review.",
        "improved": ["Focus minutes increased from 240 to 320."],
        "worsening": ["DSA follow-through dropped to 25%."],
        "steady": ["3 PM remains your strongest slot."],
    },
    "highlights": [
        {
            "category": "strength",
            "title": "Linear Algebra follow-through",
            "evidence": "5 of 5 booked sessions kept (210 min).",
            "detail": "You reliably show up and finish when Linear Algebra is scheduled.",
            "action": "Keep anchoring Linear Algebra in your 3 PM slot.",
        },
        {
            "category": "warning",
            "title": "DSA booking attrition",
            "evidence": "1 of 4 booked sessions kept (25%).",
            "detail": "Most missed work clusters around late DSA blocks.",
            "action": "Book a single 25-minute DSA Pomodoro before dinner.",
        },
    ],
    "charts": [
        {
            "kind": "bar",
            "title": "Focus by subject",
            "unit": "min",
            "items": [
                {"label": "Linear Algebra", "value": 210, "tone": "studied"},
                {"label": "DSA", "value": 110, "tone": "warning"},
            ],
        },
        {
            "kind": "stacked_bar",
            "title": "Booked follow-through",
            "series": ["Kept", "Missed"],
            "items": [
                {"label": "Linear Algebra", "primary": 5, "secondary": 0},
                {"label": "DSA", "primary": 1, "secondary": 3},
            ],
        },
    ],
    "closingQuote": {
        "leadIn": "But remember...",
        "quote": "Success is the sum of small efforts, repeated day in and day out.",
        "author": "Robert Collier",
    },
}

PREVIOUS_REPORT = {
    "id": "prev-1",
    "createdAt": "2026-12-20T12:00:00Z",
    "rangeLabel": "Last 7 days",
    "fromDate": "2026-12-13",
    "toDate": "2026-12-20",
    "title": "Earlier baseline",
    "profileOverview": "Solid start with 240 focus minutes.",
    "strengths": ["Consistent afternoons"],
    "warnings": ["Late nights slip"],
    "focusMinutes": 240,
    "followThroughPct": 70,
}


def review_payload(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "model": "auto",
        "rangeLabel": "All sessions",
        "fromDate": None,
        "toDate": None,
        "analytics": SAMPLE_ANALYTICS,
        "previousReports": [PREVIOUS_REPORT],
    }
    payload.update(overrides)
    return payload


def parse_sse(text: str) -> list[tuple[str, dict[str, object]]]:
    events: list[tuple[str, dict[str, object]]] = []
    name = ""
    data_lines: list[str] = []
    for line in text.replace("\r\n", "\n").split("\n"):
        if line.startswith("event:"):
            name = line.removeprefix("event:").strip()
        elif line.startswith("data:"):
            data_lines.append(line.removeprefix("data:").strip())
        elif not line and data_lines:
            events.append((name, json.loads("\n".join(data_lines))))
            name = ""
            data_lines = []
    if data_lines:
        events.append((name, json.loads("\n".join(data_lines))))
    return events


def test_review_prompt_covers_required_depth_and_quote() -> None:
    lower = REVIEW_SYSTEM_PROMPT.lower()
    for term in (
        "cv-profile",
        "per-subject",
        "follow-through",
        "hours of the day",
        "day-of-week",
        "pomodoro",
        "deep work",
        "on and off",
        "freestyle",
        "break discipline",
        "look-back",
        "messy",
        "contradictory",
        "but remember...",
        "famous quote",
    ):
        assert term in lower
    assert "innki study guide" not in lower


@pytest.mark.parametrize("wrapper", ["raw", "fenced", "prose"])
async def test_review_accepts_raw_fenced_and_prose_json(
    wrapper: str,
    client: httpx.AsyncClient,
    gateway: FakeGateway,
    supabase: FakeSupabase,
) -> None:
    body = json.dumps(VALID_REPORT)
    if wrapper == "fenced":
        body = f"```json\n{body}\n```"
    elif wrapper == "prose":
        body = f"Here is the completed analysis:\n{body}\nEnd."
    gateway.provider = ScriptedProvider(turn(body))

    response = await client.post(
        "/api/study/review",
        json=review_payload(),
        headers={"Authorization": f"Bearer {supabase.token()}"},
    )
    assert response.status_code == 200
    parsed = StudyReviewResponse.model_validate(response.json())
    assert parsed.resolved_model.id == "model-0"
    assert parsed.resolved_model.is_free is True
    assert parsed.resolved_model.service == "OpenRouter"
    assert parsed.report.title == VALID_REPORT["title"]
    assert parsed.report.comparison_to_previous is not None
    assert parsed.report.closing_quote.author == "Robert Collier"
    await asyncio.sleep(0.02)
    assert len(supabase.runs) == 1
    assert next(iter(supabase.runs.values()))["status"] == "completed"


async def test_review_strips_comparison_when_no_previous_reports(
    client: httpx.AsyncClient,
    gateway: FakeGateway,
) -> None:
    gateway.provider = ScriptedProvider(turn(json.dumps(VALID_REPORT)))
    response = await client.post(
        "/api/study/review",
        json=review_payload(previousReports=[]),
    )
    assert response.status_code == 200
    assert response.json()["report"]["comparisonToPrevious"] is None


@pytest.mark.parametrize(
    ("model_turn", "expected_code"),
    [
        (turn(""), "no_answer"),
        (turn("Sorry, I cannot produce JSON today."), "invalid_response"),
        (turn(json.dumps({"title": "Missing body"})), "invalid_response"),
        (
            turn(
                json.dumps(
                    {
                        "title": "No highlights",
                        "profileOverview": "Overview text.",
                        "highlights": [],
                    }
                )
            ),
            "invalid_response",
        ),
        (turn('{"title":"Cut', stop_reason="max_tokens"), "answer_too_long"),
        (turn("I decline to evaluate this.", stop_reason="refusal"), "declined"),
    ],
)
async def test_review_fails_cleanly_without_canned_report(
    model_turn: object,
    expected_code: str,
    client: httpx.AsyncClient,
    gateway: FakeGateway,
    supabase: FakeSupabase,
) -> None:
    gateway.provider = ScriptedProvider(model_turn, model_turn)
    response = await client.post(
        "/api/study/review",
        json=review_payload(),
        headers={"Authorization": f"Bearer {supabase.token()}"},
    )
    assert response.status_code == 502
    assert response.json()["error"]["code"] == "provider_failed"
    await asyncio.sleep(0.02)
    run = next(iter(supabase.runs.values()))
    assert run["status"] == "failed"
    assert run["error_code"] == expected_code


async def test_review_repairs_parse_error_on_second_turn_with_json_mode(
    client: httpx.AsyncClient,
    gateway: FakeGateway,
) -> None:
    gateway.provider = ScriptedProvider(
        turn("Sorry, not valid JSON."),
        turn(json.dumps(VALID_REPORT)),
    )
    response = await client.post("/api/study/review", json=review_payload())
    assert response.status_code == 200
    assert len(gateway.provider.requests) == 2
    assert gateway.provider.requests[0].json_mode is True
    assert "unreadable review format" in gateway.provider.requests[1].messages[-1].parts[0].text
    assert '"model":' not in gateway.provider.requests[0].messages[0].parts[0].text


async def test_review_rescues_missing_or_bad_charts_and_generic_author(
    client: httpx.AsyncClient,
    gateway: FakeGateway,
) -> None:
    report = {
        **VALID_REPORT,
        "charts": [{"kind": "bar", "title": "Broken", "items": [{"label": "X", "value": -5}]}],
        "closingQuote": {
            "leadIn": "But remember...",
            "quote": "Keep going.",
            "author": "InnKI Study Guide",
        },
    }
    gateway.provider = ScriptedProvider(turn(json.dumps(report)))
    response = await client.post("/api/study/review", json=review_payload())
    assert response.status_code == 200
    data = response.json()["report"]
    assert len(data["charts"]) == 2
    assert data["charts"][0]["title"] == "Focus by subject"
    assert data["closingQuote"]["author"] != "InnKI Study Guide"
    assert data["closingQuote"]["author"] == "Will Durant"


async def test_review_handles_empty_analytics_with_previous_reports(
    client: httpx.AsyncClient,
    gateway: FakeGateway,
) -> None:
    report = {
        **VALID_REPORT,
        "dataSufficiency": "insufficient",
        "dataNotice": "No sessions recorded in this period.",
        "charts": [],
    }
    gateway.provider = ScriptedProvider(turn(json.dumps(report)))
    response = await client.post(
        "/api/study/review",
        json=review_payload(
            analytics={"totals": {"focusMinutes": None}}, previousReports=[PREVIOUS_REPORT]
        ),
    )
    assert response.status_code == 200
    data = response.json()["report"]
    assert data["dataSufficiency"] == "insufficient"
    assert data["charts"] == []


async def test_review_maps_no_route_rate_limit_and_llm_error(
    client: httpx.AsyncClient,
    gateway: FakeGateway,
) -> None:
    gateway.provider = ScriptedProvider(*[[LLMError("unavailable", "down")]] * 3)
    failed = await client.post("/api/study/review", json=review_payload())
    assert failed.status_code == 502

    spec = RouteSpec("openrouter", "free-model")
    model = CatalogModel("model-0", "Model 0", "fast", (spec,))
    busy = ScriptedProvider(*[[LLMError("rate_limited", "429", retry_after_s=17)]] * 3)
    gateway.open_chain = lambda *_: FallbackChain([Route(model, spec, busy, uses_own_key=False)])
    limited = await client.post("/api/study/review", json=review_payload())
    assert limited.status_code == 429
    assert limited.headers["retry-after"] == "17"

    gateway.open_chain = lambda *_: FallbackChain([])
    unavailable = await client.post("/api/study/review", json=review_payload())
    assert unavailable.status_code == 503


async def test_review_validation_body_limit_rate_limit_and_byok(
    make_client: ClientFactory,
    gateway: FakeGateway,
) -> None:
    validation_client = make_client()
    gateway.provider = ScriptedProvider(turn(json.dumps(VALID_REPORT)))

    bad_dates = await validation_client.post(
        "/api/study/review",
        json=review_payload(fromDate="2026-12-25", toDate="2026-12-10"),
    )
    assert bad_dates.status_code == 422

    nested: dict[str, object] = {}
    cursor = nested
    for _ in range(14):
        child: dict[str, object] = {}
        cursor["a"] = child
        cursor = child
    too_deep = await validation_client.post(
        "/api/study/review", json=review_payload(analytics=nested)
    )
    assert too_deep.status_code == 422

    oversized = await validation_client.post(
        "/api/study/review",
        content=json.dumps(review_payload(analytics={"blob": "x" * 600_000})),
        headers={"Content-Type": "application/json"},
    )
    assert oversized.status_code == 413

    client = make_client(guest_run_burst=2, guest_runs_per_hour=2)
    ok = await client.post(
        "/api/study/review",
        json=review_payload(),
        headers={USER_PROVIDER_HEADER: "openrouter", USER_API_KEY_HEADER: "sk-user-key-123"},
    )
    assert ok.status_code == 200
    assert "openrouter" in gateway.opened[-1][1]

    gateway.provider = ScriptedProvider(turn(json.dumps(VALID_REPORT)))
    second = await client.post("/api/study/review", json=review_payload())
    assert second.status_code == 200

    third = await client.post("/api/study/review", json=review_payload())
    assert third.status_code == 429


def test_review_rejects_non_finite_analytics() -> None:
    with pytest.raises(ValueError):
        validate_analytics({"bad": float("nan")})
    with pytest.raises(ValueError):
        StudyReviewRequest.model_validate(review_payload(analytics={"bad": float("nan")}))


async def test_chat_streams_sse_and_preserves_context(
    client: httpx.AsyncClient,
    gateway: FakeGateway,
    supabase: FakeSupabase,
) -> None:
    gateway.provider = ScriptedProvider(turn("Focus on one short DSA Pomodoro at 3 PM."))
    response = await client.post(
        "/api/study/chat",
        json={
            "model": "auto",
            "report": VALID_REPORT,
            "rangeLabel": "All sessions",
            "analytics": SAMPLE_ANALYTICS,
            "previousReports": [PREVIOUS_REPORT],
            "history": [{"role": "user", "text": "What stands out?"}],
            "message": "How do I fix DSA?",
        },
        headers={"Authorization": f"Bearer {supabase.token()}"},
    )
    assert response.status_code == 200
    events = parse_sse(response.text)
    assert [name for name, _ in events] == ["run.started", "message.delta", "run.completed"]
    assert events[-1][1]["text"] == "Focus on one short DSA Pomodoro at 3 PM."
    sent = gateway.provider.requests[0]
    assert len(sent.messages) == 3
    assert sent.messages[0].parts[0].text.startswith("<study_context>")
    assert "Linear Algebra" in sent.messages[0].parts[0].text
    assert "Earlier baseline" in sent.messages[0].parts[0].text
    assert "What stands out?" in sent.messages[1].parts[0].text
    assert "How do I fix DSA?" in sent.messages[2].parts[0].text
    await asyncio.sleep(0.02)
    assert next(iter(supabase.runs.values()))["status"] == "completed"


def test_parser_normalizes_aliases_units_numeric_strings_tables_and_quotes() -> None:
    from app.study.parser import QUOTE_BANK, parse_report

    req = StudyReviewRequest.model_validate(
        review_payload(
            previousReports=[{**PREVIOUS_REPORT, "id": ""}],
            analytics={
                **SAMPLE_ANALYTICS,
                "hours": [
                    {"hour": 3, "focusMinutes": 0},
                    {"hour": 15, "focusMinutes": 140},
                ],
            },
        )
    )
    raw = (
        'Noise {"foo": 1} then report:\n'
        '{"title": "Study check", "dataSufficiency": "rich", "profileOverview": "Solid week.", '
        '"highlights": [{"category": "strength", "title": "Good", "evidence": "9 sessions", '
        '"detail": "Consistent", "action": "Keep going",}], '
        '"charts": ['
        '{"kind": "stackedBar", "title": "Follow-through", "unit": "Count", '
        '"series": ["Kept", "Missed"], '
        '"items": [{"label": "Math", "primary": "5", "secondary": "1"}]},'
        '{"kind": "line", "title": "Rate", "unit": "Percent", '
        '"points": [{"label": "Mon", "value": "82%"}]},'
        '{"kind": "table", "title": "Summary", "headers": ["Metric", "Value", "Active"], '
        '"rows": [["Sessions", 9, true], ["Avg", 35.5, false]]}'
        '], "closingQuote": {"leadIn": "But remember...", "theme": "avoidance"},}'
    )
    report = parse_report(raw, req)
    assert report.data_sufficiency == "sufficient"
    assert report.charts[0].kind == "stacked_bar"
    assert report.charts[0].unit == "sessions"
    assert report.charts[1].kind == "trend"
    assert report.charts[1].unit == "%"
    assert report.charts[1].points[0].value == 82.0
    assert report.charts[2].kind == "columns"
    assert report.charts[2].rows == [["Sessions", "9", "True"], ["Avg", "35.5", "False"]]
    assert (report.closing_quote.quote, report.closing_quote.author) in QUOTE_BANK["avoidance"]
    assert sum(len(v) for v in QUOTE_BANK.values()) >= 45


async def test_chat_clamps_long_replies_to_max_turn_length(
    client: httpx.AsyncClient,
    gateway: FakeGateway,
) -> None:
    gateway.provider = ScriptedProvider(turn("a" * 15_000))
    response = await client.post(
        "/api/study/chat",
        json={
            "model": "auto",
            "report": VALID_REPORT,
            "rangeLabel": "All sessions",
            "analytics": SAMPLE_ANALYTICS,
            "previousReports": [],
            "history": [],
            "message": "Write a lot",
        },
    )
    assert response.status_code == 200
    events = parse_sse(response.text)
    assert events[-1][0] == "run.completed"
    assert len(events[-1][1]["text"]) == 12_000


async def test_chat_empty_and_provider_error_emit_run_failed(
    client: httpx.AsyncClient,
    gateway: FakeGateway,
    supabase: FakeSupabase,
) -> None:
    payload = {
        "model": "auto",
        "report": VALID_REPORT,
        "rangeLabel": "All sessions",
        "analytics": SAMPLE_ANALYTICS,
        "previousReports": [],
        "history": [],
        "message": "Any advice?",
    }
    gateway.provider = ScriptedProvider(turn(""))
    empty = await client.post(
        "/api/study/chat",
        json=payload,
        headers={"Authorization": f"Bearer {supabase.token()}"},
    )
    events = parse_sse(empty.text)
    assert events[-1][0] == "run.failed"
    assert events[-1][1]["error"]["code"] == "no_answer"

    gateway.provider = ScriptedProvider(*[[LLMError("unavailable", "down")]] * 3)
    broken = await client.post(
        "/api/study/chat",
        json=payload,
        headers={"Authorization": f"Bearer {supabase.token()}"},
    )
    broken_events = parse_sse(broken.text)
    assert broken_events[-1][0] == "run.failed"
    assert broken_events[-1][1]["error"]["code"] == "model_unavailable"

    gateway.provider = ScriptedProvider([TextDelta("partial"), LLMError("unavailable", "cut off")])
    interrupted = await client.post(
        "/api/study/chat",
        json=payload,
        headers={"Authorization": f"Bearer {supabase.token()}"},
    )
    interrupted_events = parse_sse(interrupted.text)
    assert interrupted_events[-1][0] == "run.failed"
    assert interrupted_events[-1][1]["error"]["code"] == "interrupted"
    assert "What it already did is kept." not in interrupted_events[-1][1]["error"]["message"]


async def test_chat_enforces_body_limit_and_rate_limit(
    make_client: ClientFactory,
    gateway: FakeGateway,
) -> None:
    client = make_client(guest_run_burst=1, guest_runs_per_hour=1)
    payload = {
        "model": "auto",
        "report": VALID_REPORT,
        "rangeLabel": "All sessions",
        "analytics": SAMPLE_ANALYTICS,
        "previousReports": [],
        "history": [],
        "message": "Hello?",
    }
    oversized = await client.post(
        "/api/study/chat",
        content=json.dumps({**payload, "analytics": {"blob": "x" * 600_000}}),
        headers={"Content-Type": "application/json"},
    )
    assert oversized.status_code == 413

    gateway.provider = ScriptedProvider(turn("Hi there."))
    ok = await client.post("/api/study/chat", json=payload)
    assert ok.status_code == 200
    limited = await client.post("/api/study/chat", json=payload)
    assert limited.status_code == 429


def test_study_parser_and_prompts_handle_null_candidates_session_count_and_activity_keys():
    from app.study.parser import fallback_charts, parse_report
    from app.study.prompts import _is_zero_activity_row
    from app.study.schemas import StudyReviewRequest

    request = StudyReviewRequest(
        model="auto",
        rangeLabel="All sessions",
        analytics={
            "plans": [
                {"label": "Pomodoro", "sessionCount": 5, "avgCompletionPct": None, "keptPct": None}
            ]
        },
    )
    charts = fallback_charts(request.analytics)
    assert charts == [
        {
            "kind": "bar",
            "title": "Study plans",
            "unit": "sessions",
            "items": [{"label": "Pomodoro", "value": 5.0, "tone": "studied"}],
        }
    ]

    empty_scored = json.dumps(
        {
            "title": None,
            "profileOverview": None,
            "highlights": [],
            "dataSufficiency": None,
            "charts": [],
        }
    )
    mixed = f"{empty_scored}\n\n{json.dumps(VALID_REPORT)}"
    parsed = parse_report(mixed, request)
    assert parsed.title == VALID_REPORT["title"]

    assert _is_zero_activity_row({"focusMinutes": 0, "bookedCount": 2}) is False
    assert _is_zero_activity_row({"focusMinutes": 0, "targetedBreakCount": 1}) is False
    assert _is_zero_activity_row({"focusMinutes": 0, "bookedCount": 0}) is True
