import math
import re
from datetime import date
from typing import Annotated, Any, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_serializer,
    model_validator,
)
from pydantic.alias_generators import to_camel

MAX_ANALYTICS_DEPTH = 12
MAX_ANALYTICS_NODES = 40_000
MAX_ANALYTICS_KEYS = 2_000
MAX_ANALYTICS_ITEMS = 5_000
MAX_ANALYTICS_STRING = 20_000
MAX_ANALYTICS_NUMBER = 1e15
MAX_HIGHLIGHTS = 5
MAX_CHARTS = 6
MAX_BAR_ITEMS = 12
MAX_TREND_POINTS = 24
MAX_TABLE_ROWS = 20
MAX_TABLE_HEADERS = 6
DATE_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}$")

HighlightCategory = Literal["strength", "pattern", "warning", "experiment"]
DataSufficiency = Literal["sufficient", "limited", "insufficient"]
ChartTone = Literal["accent", "studied", "warning", "danger"]


class StudyWireModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        extra="forbid",
        allow_inf_nan=False,
    )


class OmitNoneModel(StudyWireModel):
    @model_serializer(mode="wrap")
    def _omit_none(self, handler: Any) -> dict[str, Any]:
        return {key: value for key, value in handler(self).items() if value is not None}


def validate_analytics(value: dict[str, Any]) -> dict[str, Any]:
    stack: list[tuple[Any, int]] = [(value, 1)]
    nodes = 0
    while stack:
        item, depth = stack.pop()
        nodes += 1
        if nodes > MAX_ANALYTICS_NODES:
            raise ValueError(f"analytics has more than {MAX_ANALYTICS_NODES} values.")
        if depth > MAX_ANALYTICS_DEPTH:
            raise ValueError(f"analytics is nested more than {MAX_ANALYTICS_DEPTH} levels.")
        if item is None or isinstance(item, bool):
            continue
        if isinstance(item, str):
            if len(item) > MAX_ANALYTICS_STRING:
                raise ValueError(
                    f"analytics strings cannot be longer than {MAX_ANALYTICS_STRING} characters."
                )
        elif isinstance(item, int):
            if abs(item) > MAX_ANALYTICS_NUMBER:
                raise ValueError("analytics numbers are out of range.")
        elif isinstance(item, float):
            if not math.isfinite(item) or abs(item) > MAX_ANALYTICS_NUMBER:
                raise ValueError("analytics numbers must be finite and in range.")
        elif isinstance(item, list):
            if len(item) > MAX_ANALYTICS_ITEMS:
                raise ValueError(
                    f"analytics lists cannot have more than {MAX_ANALYTICS_ITEMS} items."
                )
            stack.extend((child, depth + 1) for child in item)
        elif isinstance(item, dict):
            if len(item) > MAX_ANALYTICS_KEYS:
                raise ValueError(
                    f"analytics objects cannot have more than {MAX_ANALYTICS_KEYS} keys."
                )
            for key, child in item.items():
                if not isinstance(key, str) or len(key) > 200:
                    raise ValueError("analytics keys must be strings of at most 200 characters.")
                stack.append((child, depth + 1))
        else:
            raise ValueError("analytics must contain only JSON values.")
    return value


class PreviousReportSummary(StudyWireModel):
    id: str = Field(min_length=1, max_length=200)
    created_at: str = Field(min_length=1, max_length=80)
    range_label: str = Field(min_length=1, max_length=160)
    from_date: str | None = Field(default=None, max_length=40)
    to_date: str | None = Field(default=None, max_length=40)
    title: str = Field(min_length=1, max_length=200)
    profile_overview: str = Field(default="", max_length=5000)
    strengths: list[str] = Field(default_factory=list, max_length=12)
    warnings: list[str] = Field(default_factory=list, max_length=12)
    focus_minutes: float = Field(default=0, ge=0)
    follow_through_pct: int | None = Field(default=None, ge=0, le=100)


class StudyReviewRequest(StudyWireModel):
    model: str = Field(min_length=1, max_length=200)
    range_label: str = Field(min_length=1, max_length=160)
    from_date: str | None = Field(default=None, max_length=40)
    to_date: str | None = Field(default=None, max_length=40)
    analytics: dict[str, Any]
    previous_reports: list[PreviousReportSummary] = Field(default_factory=list, max_length=20)

    @field_validator("analytics")
    @classmethod
    def _valid_analytics(cls, value: dict[str, Any]) -> dict[str, Any]:
        return validate_analytics(value)

    @model_validator(mode="after")
    def _ordered_dates(self) -> "StudyReviewRequest":
        if (
            self.from_date
            and self.to_date
            and DATE_PATTERN.fullmatch(self.from_date)
            and DATE_PATTERN.fullmatch(self.to_date)
        ):
            try:
                start = date.fromisoformat(self.from_date)
                end = date.fromisoformat(self.to_date)
            except ValueError:
                return self
            if start > end:
                raise ValueError("fromDate must not be after toDate.")
        return self


class ResolvedModel(OmitNoneModel):
    id: str = Field(min_length=1, max_length=200)
    label: str = Field(min_length=1, max_length=200)
    is_free: bool
    service: str | None = Field(default=None, max_length=80)


class ComparisonToPrevious(StudyWireModel):
    summary: str = Field(min_length=1, max_length=2000)
    improved: list[str] = Field(default_factory=list, max_length=10)
    worsening: list[str] = Field(default_factory=list, max_length=10)
    steady: list[str] = Field(default_factory=list, max_length=10)


class ReportHighlight(StudyWireModel):
    category: HighlightCategory
    title: str = Field(min_length=1, max_length=160)
    evidence: str = Field(min_length=1, max_length=400)
    detail: str = Field(min_length=1, max_length=1200)
    action: str = Field(min_length=1, max_length=600)


class BarChartItem(OmitNoneModel):
    label: str = Field(min_length=1, max_length=80)
    value: float = Field(ge=0)
    detail: str | None = Field(default=None, max_length=200)
    tone: ChartTone | None = None


class BarChart(OmitNoneModel):
    kind: Literal["bar"]
    title: str = Field(min_length=1, max_length=120)
    subtitle: str | None = Field(default=None, max_length=200)
    unit: str | None = Field(default=None, max_length=32)
    items: list[BarChartItem] = Field(min_length=1, max_length=MAX_BAR_ITEMS)


class StackedBarItem(StudyWireModel):
    label: str = Field(min_length=1, max_length=80)
    primary: float = Field(ge=0)
    secondary: float = Field(ge=0)


class StackedBarChart(OmitNoneModel):
    kind: Literal["stacked_bar"]
    title: str = Field(min_length=1, max_length=120)
    subtitle: str | None = Field(default=None, max_length=200)
    unit: str | None = Field(default=None, max_length=32)
    series: tuple[str, str]
    items: list[StackedBarItem] = Field(min_length=1, max_length=MAX_BAR_ITEMS)


class TrendPoint(StudyWireModel):
    label: str = Field(min_length=1, max_length=80)
    value: float = Field(ge=0)


class TrendChart(OmitNoneModel):
    kind: Literal["trend"]
    title: str = Field(min_length=1, max_length=120)
    subtitle: str | None = Field(default=None, max_length=200)
    unit: str | None = Field(default=None, max_length=32)
    points: list[TrendPoint] = Field(min_length=1, max_length=MAX_TREND_POINTS)


class ColumnsChart(OmitNoneModel):
    kind: Literal["columns"]
    title: str = Field(min_length=1, max_length=120)
    subtitle: str | None = Field(default=None, max_length=200)
    headers: list[str] = Field(min_length=1, max_length=MAX_TABLE_HEADERS)
    rows: list[list[str]] = Field(min_length=1, max_length=MAX_TABLE_ROWS)

    @model_validator(mode="after")
    def _rectangular_rows(self) -> "ColumnsChart":
        width = len(self.headers)
        if any(len(row) != width for row in self.rows):
            raise ValueError("columns chart rows must match headers length.")
        return self


ReportChart = Annotated[
    BarChart | StackedBarChart | TrendChart | ColumnsChart,
    Field(discriminator="kind"),
]


class ClosingQuote(StudyWireModel):
    lead_in: str = Field(min_length=1, max_length=160)
    quote: str = Field(min_length=1, max_length=600)
    author: str = Field(min_length=1, max_length=120)


class StudyReport(StudyWireModel):
    title: str = Field(min_length=1, max_length=160)
    data_sufficiency: DataSufficiency
    data_notice: str | None = Field(default=None, max_length=600)
    profile_overview: str = Field(min_length=1, max_length=2500)
    comparison_to_previous: ComparisonToPrevious | None = None
    highlights: list[ReportHighlight] = Field(min_length=1, max_length=MAX_HIGHLIGHTS)
    charts: list[ReportChart] = Field(default_factory=list, max_length=MAX_CHARTS)
    closing_quote: ClosingQuote


class StudyReviewResponse(StudyWireModel):
    resolved_model: ResolvedModel
    report: StudyReport


class StudyChatTurn(StudyWireModel):
    role: Literal["user", "assistant"]
    text: str = Field(min_length=1, max_length=12_000)


class StudyChatRequest(StudyWireModel):
    model: str = Field(min_length=1, max_length=200)
    report: StudyReport
    range_label: str = Field(min_length=1, max_length=160)
    analytics: dict[str, Any]
    previous_reports: list[PreviousReportSummary] = Field(default_factory=list, max_length=20)
    history: list[StudyChatTurn] = Field(default_factory=list, max_length=40)
    message: str = Field(min_length=1, max_length=6_000)

    @field_validator("analytics")
    @classmethod
    def _valid_analytics(cls, value: dict[str, Any]) -> dict[str, Any]:
        return validate_analytics(value)


class StudyChatRunStarted(StudyWireModel):
    type: Literal["run.started"] = "run.started"
    model: ResolvedModel


class StudyChatDelta(StudyWireModel):
    type: Literal["message.delta"] = "message.delta"
    text: str


class StudyChatCompleted(StudyWireModel):
    type: Literal["run.completed"] = "run.completed"
    text: str


class StudyChatFailure(StudyWireModel):
    code: str
    message: str


class StudyChatRunFailed(StudyWireModel):
    type: Literal["run.failed"] = "run.failed"
    error: StudyChatFailure


StudyChatEvent = StudyChatRunStarted | StudyChatDelta | StudyChatCompleted | StudyChatRunFailed
