"""Domain errors that callers of the API can act on.

They carry a stable ``code`` and a message fit for a user, and know nothing about HTTP.
``api/error_handlers.py`` maps each class to a status code.
"""


class AppError(Exception):
    code = "internal_error"

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


class AuthenticationError(AppError):
    code = "invalid_token"


class SignInRequired(AppError):
    code = "sign_in_required"


class ReauthenticationRequired(AppError):
    """The user is signed in, but not recently enough for what they want to do."""

    code = "reauthentication_required"


class PlanLimitReached(AppError):
    code = "plan_limit"


class RateLimited(AppError):
    code = "rate_limited"

    def __init__(self, message: str, retry_after_s: int) -> None:
        super().__init__(message)
        self.retry_after_s = retry_after_s


class InvalidRequest(AppError):
    code = "invalid_request"


class ProviderFailed(AppError):
    """The AI service of the user's own account did not do what was asked."""

    code = "provider_failed"


class ModelNotSetUp(AppError):
    """This server offers the model, but its owner has not added the key for it yet."""

    code = "model_not_set_up"


class ServiceUnavailable(AppError):
    """Something this server depends on is down or not configured."""

    code = "service_unavailable"
