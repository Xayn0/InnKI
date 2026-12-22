"""Wraps SymPy functions so that only checked values reach them."""

from collections.abc import Callable, Collection, Mapping
from typing import Any

from ..errors import ExpressionError
from ..values import Function, to_math


def math_function(
    name: str, function: Callable[..., Any], keywords: Collection[str] = ()
) -> Function:
    """Expose a SymPy function. Its options stay hidden unless they are listed in ``keywords``."""

    def call(*arguments: Any, **options: Any) -> Any:
        for option in options:
            if option not in keywords:
                raise ExpressionError(f"{name} has no option {option[:40]!r} here.")
        return function(
            *(to_math(argument, name) for argument in arguments),
            **{option: to_math(value, name) for option, value in options.items()},
        )

    return Function(name, call)


def math_functions(table: Mapping[str, Callable[..., Any]]) -> dict[str, Function]:
    return {name: math_function(name, function) for name, function in table.items()}


def helper_functions(table: Mapping[str, Callable[..., Any]]) -> dict[str, Function]:
    """Expose our own functions. They check their arguments themselves."""
    return {name: Function(name, function) for name, function in table.items()}


def whole_number(value: Any, what: str, minimum: int, maximum: int) -> int:
    """Validate a count, size or index argument."""
    if isinstance(value, bool) or not isinstance(value, int):
        raise ExpressionError(f"{what} must be a whole number.")
    if not minimum <= value <= maximum:
        raise ExpressionError(f"{what} must be between {minimum} and {maximum}.")
    return value
