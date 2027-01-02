import re
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from fractions import Fraction
from typing import Any

import sympy
from sympy.logic.boolalg import Boolean
from sympy.matrices import MatrixBase

MAX_EXPRESSION_LENGTH = 4_000
MAX_PLOT_EXPRESSIONS = 12
MAX_PLOT_SAMPLES = 2_000

MAX_ITEMS = 100_000
MAX_TOTAL_ITEMS = 1_000_000
MAX_MATRIX_ENTRIES = 2_500
MAX_INTEGER_BITS = 200_000
MAX_SEQUENCE_INDEX = 20_000
MAX_PRECISION_DIGITS = 1_000

MAX_TEXT_LENGTH = 8_000
MAX_LATEX_LENGTH = 16_000
MAX_ERROR_LENGTH = 300
MAX_RESPONSE_BYTES = 4_000_000

WORKER_COUNT = 2
MAX_PENDING_JOBS = 12
MAX_JOBS_PER_WORKER = 200
MAX_TIMEOUT_S = 30.0
WORKER_STARTUP_TIMEOUT_S = 60.0
WORKER_MEMORY_BYTES = 400 * 1024 * 1024


class SandboxError(Exception):
    def __init__(self, message: str, *, retryable: bool = False) -> None:
        super().__init__(message)
        self.retryable = retryable


class ExpressionError(SandboxError):
    pass


SAFE_LABEL = re.compile(r"[A-Za-z][A-Za-z0-9]*(?:[ _-][A-Za-z0-9]+)*")
QUOTED_INTEGER = re.compile(r"0|-?[1-9][0-9]{0,30}")


@dataclass(frozen=True)
class Function:
    name: str
    call: Callable[..., Any]

    def __call__(self, *args: Any, **kwargs: Any) -> Any:
        return self.call(*args, **kwargs)


@dataclass(frozen=True)
class Text:
    value: str


@dataclass(frozen=True)
class Table:
    headers: tuple[Any, ...]
    rows: tuple[tuple[Any, ...], ...]


def from_quoted(text: str) -> Any:
    if QUOTED_INTEGER.fullmatch(text):
        return int(text)
    if SAFE_LABEL.fullmatch(text):
        return sympy.Symbol(text)
    return Text(text)


def describe(value: Any) -> str:
    match value:
        case Function():
            return f"the function {value.name}"
        case Text():
            return f"the text {value.value[:40]!r}"
        case Table():
            return "a table"
        case None:
            return "None"
        case bool():
            return "a truth value"
        case set() | frozenset():
            return "a set"
        case list() | tuple() | dict() | range():
            return f"a {type(value).__name__}"
        case MatrixBase():
            return "a matrix"
        case sympy.Symbol():
            return f"the symbol {value.name}"
        case int() | sympy.Number():
            return "a number"
        case Boolean():
            return "a condition"
        case _:
            return "an expression"


def is_scalar(value: Any) -> bool:
    if isinstance(value, bool | MatrixBase):
        return False
    return isinstance(value, int | sympy.Expr)


def to_math(value: Any, user: str) -> Any:
    match value:
        case None | bool() | int() | sympy.Basic():
            return value
        case MatrixBase():
            return value.as_immutable()
        case range():
            return list(value)
        case list() | tuple() | set() | frozenset():
            return type(value)(to_math(item, user) for item in value)
        case dict():
            return {to_math(key, user): to_math(item, user) for key, item in value.items()}
        case Function():
            raise ExpressionError(
                f"{user} needs an expression, not {describe(value)}. "
                "Write diff(x**2, x), not diff(lambda x: x**2, x)."
            )
        case _:
            raise ExpressionError(f"{user} cannot use {describe(value)}.")


def freeze(value: Any) -> Any:
    match value:
        case list() | tuple() | range():
            return tuple(freeze(item) for item in value)
        case set() | frozenset():
            return frozenset(value)
        case dict():
            raise ExpressionError("A dict cannot be an element of a set or a dict key.")
        case MatrixBase():
            return value.as_immutable()
        case _:
            return value


def ordered(values: Iterable[Any]) -> list[Any]:
    return sorted(values, key=sort_key)


def sort_key(value: Any) -> tuple[Any, ...]:
    match value:
        case tuple() | list():
            return (2, 0, [sort_key(item) for item in value])
        case set() | frozenset():
            return (3, len(value), sorted(sort_key(item) for item in value))
        case int():
            return (0, value)
        case sympy.Rational():
            return (0, Fraction(int(value.p), int(value.q)))
        case sympy.Symbol():
            return (1, value.name)
        case sympy.Expr() if value.is_number and value.is_extended_real:
            return (0, _approximate(value))
        case _:
            return (4, str(value))


def _approximate(value: sympy.Expr) -> float:
    try:
        return float(value)
    except OverflowError:
        return float("inf") if value > 0 else float("-inf")


def items(value: Any) -> list[Any]:
    match value:
        case list() | tuple() | range() | dict():
            return list(value)
        case set() | frozenset() | sympy.FiniteSet():
            return ordered(value)
        case MatrixBase():
            return value.flat()
        case sympy.Tuple():
            return list(value.args)
        case sympy.Symbol() if len(value.name) > 1:
            return [from_quoted(letter) for letter in value.name]
        case _:
            raise ExpressionError(f"Expected a list or a set, got {describe(value)}.")


def simplify_integer(value: Any) -> Any:
    return int(value) if isinstance(value, sympy.Integer) else value
