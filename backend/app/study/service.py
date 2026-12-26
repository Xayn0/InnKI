import asyncio
import logging
import math
import time
from collections.abc import AsyncGenerator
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
from app.llm.types import StopReason, TextDelta, TokenUsage, TurnFinished, TurnStarted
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
DEFAULT_RETRY_S = 60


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
        parts: list[str] = []
        async with asyncio.timeout(REVIEW_TIMEOUT_S):
            async with aclosing(chain.stream(review_prompts(request))) as events:
                async for event in events:
                    if isinstance(event, TextDelta):
                        parts.append(event.text)
                    elif isinstance(event, TurnFinished):
                        usage = event.usage
                        stop_reason = event.stop_reason
                        if not parts and event.message.text:
                            parts.append(event.message.text)
        report = parse_report("".join(parts), request)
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
        info = explain_interruption(error, chain.pinned)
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
        async with aclosing(chain.stream(chat_prompts(request))) as events:
            async for event in events:
                if isinstance(event, TurnStarted):
                    if not started:
                        started = True
                        yield StudyChatRunStarted(model=_resolved_model(chain))
                elif isinstance(event, TextDelta):
                    if event.text:
                        chunks.append(event.text)
                        yield StudyChatDelta(text=event.text)
                elif isinstance(event, TurnFinished):
                    usage = event.usage
                    stop_reason = event.stop_reason
                    if not chunks and event.message.text:
                        chunks.append(event.message.text)
                        yield StudyChatDelta(text=event.message.text)
        full_text = "".join(chunks)
        if full_text.strip():
            status = "completed"
            yield StudyChatCompleted(text=full_text)
        else:
            info = (STOPPED_EARLY.get(stop_reason) if stop_reason else None) or NO_ANSWER
            status, error_code = "failed", info.code
            yield StudyChatRunFailed(error=StudyChatFailure(code=info.code, message=info.message))
    except NoRouteAvailable as error:
        info = explain_no_route(error)
        status, error_code = "failed", info.code
        yield StudyChatRunFailed(error=StudyChatFailure(code=info.code, message=info.message))
    except LLMError as error:
        info = explain_interruption(error, chain.pinned)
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
