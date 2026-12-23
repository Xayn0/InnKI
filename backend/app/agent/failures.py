"""Words for what can go wrong during a run. Each message says what the user can do about it."""

from collections.abc import Sequence

from app.agent.protocol import ErrorInfo
from app.core.durations import describe_seconds
from app.llm.base import LLMError
from app.llm.catalog import FREE
from app.llm.chain import FailedRoute, NoRouteAvailable
from app.llm.types import StopReason

A_FEW_MINUTES_S = 300.0

INTERNAL = ErrorInfo(
    code="internal_error", message="Something went wrong on our side. Please try again."
)
NO_ANSWER = ErrorInfo(
    code="no_answer", message="The AI came back without an answer. Please try again."
)
STEP_LIMIT = ErrorInfo(
    code="step_limit",
    message="This took too many steps, so I stopped. Try asking for a smaller piece.",
)
TIME_LIMIT = ErrorInfo(
    code="time_limit",
    message="This took too long, so I stopped. What is already done is kept. Try asking for a "
    "smaller piece.",
)

STOPPED_EARLY: dict[StopReason, ErrorInfo] = {
    "max_tokens": ErrorInfo(
        code="answer_too_long",
        message="The answer got too long and was cut off. Try asking for a smaller piece.",
    ),
    "refusal": ErrorInfo(code="declined", message="The AI model declined to answer this."),
}


def explain_no_route(error: NoRouteAvailable) -> ErrorInfo:
    """The most useful single reason why no model could start."""
    failures = error.failures
    if not failures:
        return ErrorInfo(
            code="no_model",
            message="This model needs your own AI account. Connect one in the settings, or choose "
            "Auto.",
        )
    for failure in failures:
        if failure.route.uses_own_key and failure.error.reason in ("no_credit", "bad_key"):
            return ErrorInfo(code=failure.error.reason, message=_own_key_problem(failure))

    busy = [failure for failure in failures if failure.error.reason == "rate_limited"]
    if busy:
        model = busy[-1].route.model
        who = "All free AI models are" if model.id == FREE.id else f"{model.label} is"
        when = _when_to_retry([failure.error for failure in busy])
        return ErrorInfo(
            code="rate_limited",
            message=f"{who} busy right now. {when}, or connect your own key in the settings.",
        )
    reasons = {failure.error.reason for failure in failures}
    if reasons <= {"no_credit", "bad_key"}:
        return ErrorInfo(
            code="no_credit",
            message="The shared AI account is used up for now. Connect your own key in the "
            "settings to continue.",
        )
    return ErrorInfo(
        code="model_unavailable", message="No AI model could be reached. Please try again."
    )


def explain_interruption(error: LLMError) -> ErrorInfo:
    """Why the model that had started the run could not finish it."""
    if error.reason == "rate_limited":
        when = _when_to_retry([error])
        message = f"The AI reached its usage limit before it finished. {when}."
    else:
        message = "The AI was cut off before it finished. Please try again."
    return ErrorInfo(code="interrupted", message=f"{message} What it already did is kept.")


def _when_to_retry(errors: Sequence[LLMError]) -> str:
    """Only as exact as the providers were: one that gave no time may be back any minute."""
    waits = [error.retry_after_s or A_FEW_MINUTES_S for error in errors]
    if min(waits) == A_FEW_MINUTES_S:
        return "Try again in a few minutes"
    return f"Try again in about {describe_seconds(min(waits))}"


def own_key_notice(failures: Sequence[FailedRoute]) -> str | None:
    """Why the user's own key was not used, when a run continued without it."""
    for failure in failures:
        if failure.route.uses_own_key:
            return _own_key_problem(failure)
    return None


def _own_key_problem(failure: FailedRoute) -> str:
    # Users connect "openrouter" or "anthropic"; both names double as endpoint prefixes.
    account = "Anthropic" if failure.route.spec.endpoint == "anthropic" else "OpenRouter"
    match failure.error.reason:
        case "no_credit":
            return f"Your {account} account has no credit for {failure.route.model.label}."
        case "bad_key":
            return f"{account} did not accept your key. Reconnect it in the settings."
        case "rate_limited":
            return f"Your {account} account has reached its rate limit."
        case "unavailable" | "timed_out" | "rejected":
            return f"{account} could not run {failure.route.model.label}."
