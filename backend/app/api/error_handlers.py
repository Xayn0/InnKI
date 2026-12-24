"""The one place where errors become HTTP responses.

Every error body has the shape ``{"error": {"code": ..., "message": ...}}``, the same object
that ``run.failed`` events carry.
"""

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from app.agent.protocol import ErrorInfo
from app.core.errors import (
    AppError,
    AuthenticationError,
    InvalidRequest,
    ModelNotSetUp,
    PlanLimitReached,
    ProviderFailed,
    RateLimited,
    ReauthenticationRequired,
    ServiceUnavailable,
    SignInRequired,
)

STATUS_CODES: dict[type[AppError], int] = {
    InvalidRequest: 422,
    AuthenticationError: 401,
    SignInRequired: 401,
    ReauthenticationRequired: 403,
    PlanLimitReached: 403,
    RateLimited: 429,
    ProviderFailed: 502,
    ModelNotSetUp: 503,
    ServiceUnavailable: 503,
}


def register_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(AppError, _handle_app_error)
    app.add_exception_handler(RequestValidationError, _handle_validation_error)
    app.add_exception_handler(HTTPException, _handle_http_exception)
    app.add_exception_handler(Exception, _handle_unexpected_error)


async def _handle_app_error(_: Request, error: AppError) -> JSONResponse:
    headers = {}
    if isinstance(error, RateLimited):
        headers["Retry-After"] = str(error.retry_after_s)
    if isinstance(error, AuthenticationError | SignInRequired):
        headers["WWW-Authenticate"] = "Bearer"
    return _respond(STATUS_CODES.get(type(error), 500), error.code, error.message, headers)


async def _handle_validation_error(_: Request, error: RequestValidationError) -> JSONResponse:
    """Names the invalid fields. FastAPI's default would echo their content, snapshot included."""
    problems = [
        f"{'.'.join(str(part) for part in problem['loc'])}: {problem['msg']}"
        for problem in error.errors()
    ]
    return _respond(422, InvalidRequest.code, "; ".join(problems))


async def _handle_http_exception(_: Request, error: HTTPException) -> JSONResponse:
    return _respond(error.status_code, f"http_{error.status_code}", error.detail, error.headers)


async def _handle_unexpected_error(_: Request, __: Exception) -> JSONResponse:
    return _respond(500, "internal_error", "Something went wrong on our side. Please try again.")


def _respond(status: int, code: str, message: str, headers=None) -> JSONResponse:
    body = {"error": ErrorInfo(code=code, message=message).to_wire()}
    return JSONResponse(body, status_code=status, headers=headers)
