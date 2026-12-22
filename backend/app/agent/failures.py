"""Words for what can go wrong during a run. Each message says what the user can do about it."""

from collections.abc import Sequence

from app.agent.protocol import ErrorInfo
from app.llm.chain import FailedRoute, NoRouteAvailable
from app.llm.types import StopReason

INTERNAL = ErrorInfo(
    code="internal_error", message="Something went wrong on our side. Please try again."
)
INTERRUPTED = ErrorInfo(
    code="interrupted",
    message="The AI was cut off before it finished. Anything already on the canvas is kept.",
)
NO_ANSWER = ErrorInfo(
    code="no_answer", message="The AI came back without an answer. Please try again."
)
STEP_LIMIT = ErrorInfo(
    code="step_limit",
    message="This took too many steps, so I stopped. Try asking for a smaller piece.",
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
            message="No AI account is set up for this model. Connect your own key in the settings.",
        )
    for failure in failures:
        if failure.route.uses_own_key and failure.error.reason in ("no_credit", "bad_key"):
            return ErrorInfo(code=failure.error.reason, message=_own_key_problem(failure))

    reasons = {failure.error.reason for failure in failures}
    if "rate_limited" in reasons:
        return ErrorInfo(
            code="rate_limited",
            message="The AI models are busy right now. Try again in a minute, or connect your own "
            "key in the settings.",
        )
    if reasons <= {"no_credit", "bad_key"}:
        label = failures[-1].route.model.label
        return ErrorInfo(
            code="no_credit",
            message=f"{label} is not available on this server right now. Choose Auto, or connect "
            "your own key in the settings.",
        )
    return ErrorInfo(
        code="model_unavailable", message="No AI model could be reached. Please try again."
    )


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
