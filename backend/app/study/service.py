import asyncio
import logging
import math
import time
from collections.abc import AsyncGenerator, Mapping, Sequence
from contextlib import aclosing

from app.agent.failures import (
    INTERNAL,
    NO_ANSWER,
    STOPPED_EARLY,
    explain_interruption,
    explain_no_route,
)
from app.agent.protocol import ErrorInfo
from app.agent.runner import OnRunEnd, RunReport
from app.core.errors import AppError, ModelNotSetUp, ProviderFailed, RateLimited
from app.llm.accounts import ALL_SERVICES
from app.llm.base import LLMError
from app.llm.catalog import FREE, model_for_route
from app.llm.chain import FallbackChain, NoRouteAvailable
from app.llm.types import (
    AssistantMessage,
    Message,
    Prompt,
    PromptForm,
    StopReason,
    TextDelta,
    TextPart,
    TokenUsage,
    TurnFinished,
    TurnStarted,
    UserMessage,
)
from app.study.parser import ReportParseError, parse_report
from app.study.prompts import chat_prompts, review_prompts
from app.study.schemas import (
    ResolvedModel,
    StudyChatCompleted,
    StudyChatDelta,
    StudyChatEvent,
    StudyChatFailure,
    StudyChatRequest,
    StudyChatRunFailed,
    StudyChatRunStarted,
    StudyReviewRequest,
    StudyReviewResponse,
)

logger = logging.getLogger(__name__)

REVIEW_TIMEOUT_S = 180.0
CHAT_TIMEOUT_S = 120.0
MAX_CHAT_REPLY_CHARS = 12_000
DEFAULT_RETRY_S = 60


async def _collect_text(
    chain: FallbackChain,
    prompts: Mapping[PromptForm, Prompt],
    steps: Sequence[Message] = (),
    *,
    turn_cap_s: float | None = None,
) -> tuple[str, TokenUsage, StopReason | None]:
    parts: list[str] = []
    usage = TokenUsage()
    stop_reason: StopReason | None = None
    async with aclosing(chain.stream(prompts, steps, turn_cap_s=turn_cap_s)) as events:
        async for event in events:
            if isinstance(event, TextDelta):
                parts.append(event.text)
            elif isinstance(event, TurnFinished):
                usage = event.usage
                stop_reason = event.stop_reason
                if not parts and event.message.text:
                    parts.append(event.message.text)
    return "".join(parts), usage, stop_reason


async def run_review(
    request: StudyReviewRequest,
    chain: FallbackChain,
    on_end: OnRunEnd | None,
) -> StudyReviewResponse:
    started_at = time.monotonic()
    status = "failed"
    error_code: str | None = None
    usage = TokenUsage()
    stop_reason: StopReason | None = None
    try:
        prompts = review_prompts(request)
        async with asyncio.timeout(REVIEW_TIMEOUT_S):
            raw_text, first_usage, stop_reason = await _collect_text(
                chain, prompts, turn_cap_s=REVIEW_TIMEOUT_S
            )
            usage += first_usage
            try:
                report = parse_report(raw_text, request)
            except ReportParseError as first_error:
                if not raw_text.strip() or (stop_reason and stop_reason in STOPPED_EARLY):
                    raise
                repair_steps = (
                    AssistantMessage(text=raw_text[:8_000]),
                    UserMessage(
                        parts=(
                            TextPart(
                                text=(
                                    "Your previous response could not be parsed: "
                                    f"{first_error.message}\n"
                                    "Return ONLY one valid JSON object matching the exact schema, "
                                    "with no markdown fences or extra prose."
                                )
                            ),
                        )
                    ),
                )
                try:
                    repaired_text, repair_usage, repair_stop = await _collect_text(
                        chain, prompts, repair_steps, turn_cap_s=REVIEW_TIMEOUT_S
                    )
                except (LLMError, NoRouteAvailable):
                    raise first_error from None
                usage += repair_usage
                stop_reason = repair_stop
                report = parse_report(repaired_text, request)
        resolved = _resolved_model(chain)
        status = "completed"
        return StudyReviewResponse(resolved_model=resolved, report=report)
    except ReportParseError as error:
        info = STOPPED_EARLY.get(stop_reason) if stop_reason else None
        if info is None:
            info = ErrorInfo(code=error.code, message=error.message)
        error_code = info.code
        raise ProviderFailed(info.message) from error
    except NoRouteAvailable as error:
        info = explain_no_route(error)
        error_code = info.code
        raise _review_failure(info, _retry_after(error)) from error
    except LLMError as error:
        info = explain_interruption(error, chain.pinned, keep_note=False)
        error_code = info.code
        raise _review_failure(info, error.retry_after_s) from error
    except TimeoutError as error:
        error_code = "time_limit"
        raise ProviderFailed("The review took too long to finish. Please try again.") from error
    except AppError as error:
        error_code = error.code
        raise
    except Exception:
        error_code = INTERNAL.code
        logger.exception("A study review crashed")
        raise
    finally:
        if on_end:
            on_end(RunReport(status, error_code, usage, time.monotonic() - started_at))


async def stream_chat(
    request: StudyChatRequest,
    chain: FallbackChain,
    on_end: OnRunEnd | None,
) -> AsyncGenerator[StudyChatEvent, None]:
    started_at = time.monotonic()
    status = "cancelled"
    error_code: str | None = None
    usage = TokenUsage()
    stop_reason: StopReason | None = None
    try:
        started = False
        chunks: list[str] = []
        emitted_len = 0
        async with asyncio.timeout(CHAT_TIMEOUT_S):
            async with aclosing(chain.stream(chat_prompts(request))) as events:
                async for event in events:
                    if isinstance(event, TurnStarted):
                        if not started:
                            started = True
                            yield StudyChatRunStarted(model=_resolved_model(chain))
                    elif isinstance(event, TextDelta):
                        if event.text and emitted_len < MAX_CHAT_REPLY_CHARS:
                            piece = event.text[: MAX_CHAT_REPLY_CHARS - emitted_len]
                            chunks.append(piece)
                            emitted_len += len(piece)
                            yield StudyChatDelta(text=piece)
                    elif isinstance(event, TurnFinished):
                        usage = event.usage
                        stop_reason = event.stop_reason
                        if not chunks and event.message.text:
                            piece = event.message.text[:MAX_CHAT_REPLY_CHARS]
                            chunks.append(piece)
                            emitted_len += len(piece)
                            yield StudyChatDelta(text=piece)
        full_text = "".join(chunks)[:MAX_CHAT_REPLY_CHARS]
        if full_text.strip():
            status = "completed"
            yield StudyChatCompleted(text=full_text)
        else:
            info = (STOPPED_EARLY.get(stop_reason) if stop_reason else None) or NO_ANSWER
            status, error_code = "failed", info.code
            yield StudyChatRunFailed(error=StudyChatFailure(code=info.code, message=info.message))
    except TimeoutError:
        status, error_code = "failed", "time_limit"
        yield StudyChatRunFailed(
            error=StudyChatFailure(
                code="time_limit",
                message="The reply took too long to finish. Please try again.",
            )
        )
    except NoRouteAvailable as error:
        info = explain_no_route(error)
        status, error_code = "failed", info.code
        yield StudyChatRunFailed(error=StudyChatFailure(code=info.code, message=info.message))
    except LLMError as error:
        info = explain_interruption(error, chain.pinned, keep_note=False)
        status, error_code = "failed", info.code
        yield StudyChatRunFailed(error=StudyChatFailure(code=info.code, message=info.message))
    except asyncio.CancelledError:
        status = "cancelled"
        raise
    except Exception:
        status, error_code = "failed", INTERNAL.code
        logger.exception("A study chat run crashed")
        yield StudyChatRunFailed(
            error=StudyChatFailure(code=INTERNAL.code, message=INTERNAL.message)
        )
    finally:
        if on_end:
            on_end(RunReport(status, error_code, usage, time.monotonic() - started_at))


def _resolved_model(chain: FallbackChain) -> ResolvedModel:
    route = chain.pinned or next(iter(chain.routes), None)
    if route is None:
        return ResolvedModel(id="auto", label="Auto", is_free=True)
    shown = model_for_route(route.spec) if route.model.id == FREE.id else None
    target = shown or route.model
    is_free = target.price is None and not target.id.startswith("own:")
    return ResolvedModel(
        id=target.id,
        label=target.label,
        is_free=is_free,
        service=ALL_SERVICES[route.spec.account].label,
    )


def _review_failure(info: ErrorInfo, retry_after_s: float | None) -> AppError:
    if info.code == "rate_limited":
        retry = max(1, math.ceil(retry_after_s)) if retry_after_s else DEFAULT_RETRY_S
        return RateLimited(info.message, retry)
    if info.code == "no_model":
        return ModelNotSetUp(info.message)
    return ProviderFailed(info.message)


def _retry_after(error: NoRouteAvailable) -> float | None:
    waits = [
        failure.error.retry_after_s for failure in error.failures if failure.error.retry_after_s
    ]
    return min(waits) if waits else None
