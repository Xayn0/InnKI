"""Words for what can go wrong during a run. Each message says what the user can do about it."""

from collections.abc import Sequence

from app.agent.protocol import ErrorInfo
from app.core.durations import describe_seconds
from app.llm.accounts import ALL_SERVICES, SERVICES, Account
from app.llm.base import FailureReason, LLMError
from app.llm.catalog import FREE, FREE_MODELS, model_for_route
from app.llm.chain import FailedRoute, NoRouteAvailable, Route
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
    if all(failure.route.uses_own_key for failure in failures):
        return _explain_own_failure(failures[-1])
    if failures[-1].route.model in FREE_MODELS:
        return _explain_free_model(failures[-1])

    busy = [failure for failure in failures if failure.error.reason == "rate_limited"]
    tried = _tried_services(failures)
    if busy:
        model = busy[-1].route.model
        who = "All free AI models are" if model.id == FREE.id else f"{model.label} is"
        when = _when_to_retry([failure.error for failure in busy])
        return ErrorInfo(
            code="rate_limited",
            message=f"{who} busy right now. {when}, or connect your own AI account in the "
            f"settings.{tried}",
        )
    reasons = {failure.error.reason for failure in failures}
    if reasons <= {"no_credit", "bad_key"}:
        return ErrorInfo(
            code="no_credit",
            message="The shared AI account is used up for now. Connect your own AI account in the "
            "settings to continue.",
        )
    return ErrorInfo(
        code="model_unavailable",
        message="No AI model answered. Try again in a moment, or connect your own AI account in "
        f"the settings.{tried}",
    )


def _explain_free_model(failure: FailedRoute) -> ErrorInfo:
    """Why one free model, which the user has chosen by name, did not answer."""
    route, error = failure.route, failure.error
    service, model = ALL_SERVICES[route.spec.account].label, route.model.label
    match error.reason:
        case "rate_limited":
            return ErrorInfo(
                code="rate_limited",
                message=f"{model} is busy, or InnKI has used up what {service} gives for free. "
                f"{_when_to_retry([error])}, or choose another model.",
            )
        case "bad_key":
            problem = f"{service} did not accept InnKI's key. It may be wrong or not active yet"
        case "no_credit":
            problem = f"InnKI has used up what {service} gives for free"
        case "rejected":
            problem = f"{service} refused the question to {model}"
        case "unavailable" | "timed_out":
            problem = f"{model} did not answer. {service} may have a problem"
    return ErrorInfo(code="model_unavailable", message=f"{problem}. Choose another model for now.")


def explain_interruption(error: LLMError, route: Route | None = None) -> ErrorInfo:
    """Why the model that had started the run could not finish it."""
    who = _route_label(route) if route else "The AI"
    if error.reason == "rate_limited":
        when = _when_to_retry([error])
        message = f"{who} reached its usage limit before it finished. {when}."
    else:
        message = f"{who} was cut off before it finished. Please try again."
    return ErrorInfo(code="interrupted", message=f"{message} What it already did is kept.")


def _route_label(route: Route) -> str:
    shown = model_for_route(route.spec) if route.model.id == FREE.id else None
    label = (shown or route.model).label
    service = ALL_SERVICES[route.spec.account].label
    return f"{label} ({service})"


def _tried_services(failures: Sequence[FailedRoute]) -> str:
    names = list(dict.fromkeys(ALL_SERVICES[f.route.spec.account].label for f in failures))
    if len(names) <= 1:
        return ""
    return f" Tried {', '.join(names)}."


def _when_to_retry(errors: Sequence[LLMError]) -> str:
    """Only as exact as the providers were: one that gave no time may be back any minute."""
    waits = [error.retry_after_s or A_FEW_MINUTES_S for error in errors]
    if min(waits) == A_FEW_MINUTES_S:
        return "Try again in a few minutes"
    return f"Try again in about {describe_seconds(min(waits))}"


OWN_KEYS_UNREADABLE = (
    "Your saved AI keys could not all be read, so the shared AI of InnKI answers. If this happens "
    "again, connect your account anew in the settings."
)


NOTES_LEFT_OUT = (
    "The AI model that was available reads too little at a time, so it answered without your other "
    "notes."
)


def own_key_notice(failures: Sequence[FailedRoute]) -> str | None:
    """Why the user's own key was not used, when a run continued without it."""
    for failure in failures:
        if failure.route.uses_own_key:
            return f"{_own_key_problem(failure)} The shared AI of InnKI answered instead."
    return None


def missing_abilities_notice(route: Route) -> str | None:
    """What the user has to know about the answer of a model that cannot do everything."""
    model = route.model.label
    no_images = f"{model} cannot read images, so it does not see handwriting and drawings"
    no_tools = "cannot use tools, so it answers here and writes nothing on the canvas"
    match route.spec.prompt_form:
        case "no-images":
            return f"{no_images}, only typed text."
        case "no-tools":
            return f"{model} {no_tools}."
        case "text-only":
            return f"{no_images}. It also {no_tools}."
        case "full" | "short":
            return None


def describe_own_account(
    account: Account, reason: FailureReason, model_label: str | None = None
) -> str:
    """What went wrong with the user's own account, when it was asked to run a model or to list
    them all (no `model_label`).
    """
    service = SERVICES[account].label
    owner = service if account == "custom" else f"Your {service} account"
    match reason:
        case "no_credit":
            return f"{owner} has no credit" + (f" for {model_label}." if model_label else ".")
        case "bad_key":
            return f"{service} did not accept your key. Reconnect it in the settings."
        case "rate_limited":
            return f"{service} is busy, or your account has reached its limit."
        case "rejected":
            return (
                f"{service} does not run {model_label} for you. Check its name and your key."
                if model_label
                else f"{service} sent no list of models. Check your key, or type a name yourself."
            )
        case "unavailable" | "timed_out":
            hint = " Check its address, which has to be public." if account == "custom" else ""
            problem = (
                f"cannot run {model_label} right now" if model_label else "could not be reached"
            )
            return f"{service} {problem}.{hint}"


def _own_key_problem(failure: FailedRoute) -> str:
    route = failure.route
    return describe_own_account(route.spec.account, failure.error.reason, route.model.label)


def _explain_own_failure(failure: FailedRoute) -> ErrorInfo:
    message = _own_key_problem(failure)
    if failure.error.reason != "rate_limited":
        return ErrorInfo(code="model_unavailable", message=message)
    return ErrorInfo(code="rate_limited", message=f"{message} {_when_to_retry([failure.error])}.")
