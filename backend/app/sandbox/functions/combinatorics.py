"""Enumerations, iterated functions and tables."""

import itertools
import math
from collections.abc import Callable
from typing import Any

from ..errors import ExpressionError
from ..limits import MAX_ITEMS
from ..values import Function, Table, describe, freeze, items
from .gate import helper_functions, whole_number

MAX_ITERATIONS = 10_000


def powerset(values: Any) -> frozenset[frozenset[Any]]:
    """All subsets. The formatter lists them by size."""
    elements = _distinct(values)
    _check_count(2 ** len(elements), f"2**{len(elements)} subsets", "2**n")
    return frozenset(
        frozenset(subset)
        for size in range(len(elements) + 1)
        for subset in itertools.combinations(elements, size)
    )


def combinations(values: Any, size: Any) -> list[tuple[Any, ...]]:
    elements = items(values)
    size = whole_number(size, "The size", 0, MAX_ITEMS)
    _check_count(math.comb(len(elements), size), "combinations", "binomial(n, k)")
    return list(itertools.combinations(elements, size))


def permutations(values: Any, size: Any = None) -> list[tuple[Any, ...]]:
    elements = items(values)
    size = len(elements) if size is None else whole_number(size, "The size", 0, MAX_ITEMS)
    _check_count(math.perm(len(elements), size), "permutations", "factorial(n)")
    return list(itertools.permutations(elements, size))


def cartesian(*collections: Any) -> list[tuple[Any, ...]]:
    factors = [items(collection) for collection in collections]
    _check_count(math.prod(map(len, factors)), "tuples", "a product of sizes")
    return list(itertools.product(*factors))


def _distinct(values: Any) -> list[Any]:
    return list(dict.fromkeys(freeze(value) for value in items(values)))


def _check_count(count: int, what: str, counting_formula: str) -> None:
    if count > MAX_ITEMS:
        raise ExpressionError(
            f"Too many {what} to list. To count them, use {counting_formula} instead."
        )


def iterate(function: Any, start: Any, times: Any) -> list[Any]:
    """Return [x0, f(x0), f(f(x0)), ...] with ``times`` applications of ``function``."""
    _require_function(function, "iterate(f, x0, n)")
    values = [start]
    for _ in range(whole_number(times, "The number of iterations", 0, MAX_ITERATIONS)):
        values.append(function(values[-1]))
    return values


def compose(*functions: Any) -> Function:
    """compose(f, g) is the function x -> f(g(x))."""
    for function in functions:
        _require_function(function, "compose(f, g)")

    def call(value: Any) -> Any:
        for function in reversed(functions):
            value = function(value)
        return value

    return Function("composition", call)


def _require_function(value: Any, usage: str) -> Callable[..., Any]:
    if not isinstance(value, Function):
        raise ExpressionError(
            f"{usage} needs a function such as lambda x: x**2, not {describe(value)}."
        )
    return value


def table(rows: Any, headers: Any = ()) -> Table:
    """Lay out rows, for example table([(n, n**2) for n in range(5)], ['n', 'n^2'])."""
    checked_rows = tuple(tuple(items(row)) for row in items(rows))
    checked_headers = tuple(items(headers))
    widths = {len(row) for row in checked_rows} | ({len(checked_headers)} if headers else set())
    if len(widths) != 1:
        raise ExpressionError("Every table row needs as many cells as there are headers.")
    return Table(checked_headers, checked_rows)


FUNCTIONS = helper_functions(
    {
        "powerset": powerset,
        "combinations": combinations,
        "permutations": permutations,
        "cartesian": cartesian,
        "iterate": iterate,
        "compose": compose,
        "table": table,
    }
)
