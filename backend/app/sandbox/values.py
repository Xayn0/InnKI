"""The value model of the expression language.

A value is one of: ``int``, ``bool``, ``None``, a SymPy object, a list, tuple, set, frozenset, dict
or range of values, a :class:`Function`, a :class:`Table`, or :class:`Text`.

There is deliberately no ``str``. SymPy turns strings into code (``sympify`` calls ``eval``), so a
quoted literal becomes a symbol, a number or an opaque ``Text`` before anything else can see it.
"""

import re
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from fractions import Fraction
from typing import Any

import sympy
from sympy.logic.boolalg import Boolean
from sympy.matrices import MatrixBase

from .errors import ExpressionError

SAFE_LABEL = re.compile(r"[A-Za-z][A-Za-z0-9]*(?:[ _-][A-Za-z0-9]+)*")
QUOTED_INTEGER = re.compile(r"0|-?[1-9][0-9]{0,30}")


@dataclass(frozen=True)
class Function:
    """A callable value: a function from the namespace or a lambda written in the expression."""

    name: str
    call: Callable[..., Any]

    def __call__(self, *args: Any, **kwargs: Any) -> Any:
        return self.call(*args, **kwargs)


@dataclass(frozen=True)
class Text:
    """Quoted text that is not a plain name. It can be displayed but not computed with."""

    value: str


@dataclass(frozen=True)
class Table:
    """Rows with optional headers, produced by ``table()`` and only meant to be displayed."""

    headers: tuple[Any, ...]
    rows: tuple[tuple[Any, ...], ...]


def from_quoted(text: str) -> Any:
    """Turn a quoted literal into a value: ``'A'`` is the symbol A and ``'3'`` is the number 3."""
    if QUOTED_INTEGER.fullmatch(text):
        return int(text)
    if SAFE_LABEL.fullmatch(text):
        return sympy.Symbol(text)
    return Text(text)


def describe(value: Any) -> str:
    """Name the type of a value for an error message."""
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
    """Tell numbers and symbolic expressions from truth values, matrices and collections."""
    if isinstance(value, bool | MatrixBase):
        return False
    return isinstance(value, int | sympy.Expr)


def to_math(value: Any, user: str) -> Any:
    """Check that ``value`` may be handed to SymPy on behalf of the function called ``user``.

    This is the gate in front of every SymPy call. Only known types pass, so callbacks and text
    never reach code that might call or parse them.
    """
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
    """Return a hashable equivalent, so that sets of sets and sets of lists work."""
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
    """Sort mixed values the way a person would: numbers, names, then collections by size."""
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
    """List the elements of a collection. Sets are visited in sorted order, not hash order."""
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
            # A quoted word such as 'abc': its elements are its letters.
            return [from_quoted(letter) for letter in value.name]
        case _:
            raise ExpressionError(f"Expected a list or a set, got {describe(value)}.")


def simplify_integer(value: Any) -> Any:
    """Return a Python int when the value is a whole number, for fast indexing and counting."""
    return int(value) if isinstance(value, sympy.Integer) else value
