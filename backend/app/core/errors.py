import math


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
    code = "provider_failed"


class ModelNotSetUp(AppError):
    code = "model_not_set_up"


class ServiceUnavailable(AppError):
    code = "service_unavailable"


def describe_seconds(seconds: float) -> str:
    seconds = max(1, math.ceil(seconds))
    if seconds < 90:
        return "1 second" if seconds == 1 else f"{seconds} seconds"
    return f"{math.ceil(seconds / 60)} minutes"
