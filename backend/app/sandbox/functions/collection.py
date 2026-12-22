"""Python's collection built-ins, re-implemented over sandbox values.

They return lists where Python returns lazy iterators, and they visit sets in sorted order.
"""

import builtins
from collections.abc import Callable
from typing import Any

import sympy

from ..errors import ExpressionError
from ..limits import MAX_ITEMS
from ..operators import truth
from ..values import freeze, is_scalar, items, sort_key, to_math
from .gate import helper_functions


def make_range(*bounds: Any) -> range:
    if not all(isinstance(bound, int) for bound in bounds):
        raise ExpressionError(
            "range needs whole numbers. For symbolic bounds use summation(e, (k, 1, n))."
        )
    result = range(*bounds)
    # len() itself overflows on huge ranges, so compare the last index instead.
    if result[MAX_ITEMS : MAX_ITEMS + 1]:
        raise ExpressionError(
            f"range is limited to {MAX_ITEMS} elements. For large sums use summation(e, (k, 1, n))."
        )
    return result


def add_up(values: Any, start: Any = 0) -> Any:
    first, *rest = [start, *to_math(items(values), "sum")]
    if rest and first == 0:
        # Starting at 0 would fail for a list of matrices.
        first, *rest = rest
    return builtins.sum(rest, start=first)


def multiply_all(values: Any) -> Any:
    return sympy.prod(to_math(items(values), "prod"))


def sort(values: Any, key: Callable[[Any], Any] | None = None, reverse: Any = False) -> list[Any]:
    return sorted(items(values), key=_sort_by(key), reverse=truth(reverse))


def _sort_by(key: Callable[[Any], Any] | None) -> Callable[[Any], Any]:
    return sort_key if key is None else lambda value: sort_key(key(value))


def _extreme(choose: Callable[..., Any], symbolic: Callable[..., Any]) -> Callable[..., Any]:
    """Build min or max. Numbers and symbols go through SymPy, which can leave them undecided."""

    def call(*values: Any, key: Callable[[Any], Any] | None = None) -> Any:
        candidates = items(values[0]) if len(values) == 1 else list(values)
        if not candidates:
            raise ExpressionError("The collection is empty.")
        if key is None and all(is_scalar(candidate) for candidate in candidates):
            return symbolic(*candidates)
        return choose(candidates, key=_sort_by(key))

    return call


def make_dict(pairs: Any) -> dict[Any, Any]:
    if isinstance(pairs, dict):
        return dict(pairs)
    return {freeze(key): value for key, value in (items(pair) for pair in items(pairs))}


def _require_dict(value: Any) -> dict[Any, Any]:
    if not isinstance(value, dict):
        raise ExpressionError("Expected a dict.")
    return value


def truncate(value: Any) -> int:
    return int(to_math(value, "int"))


def round_to(value: Any, digits: Any = 0) -> Any:
    return sympy.sympify(to_math(value, "round")).round(digits)


FUNCTIONS = helper_functions(
    {
        "range": make_range,
        "len": lambda values: len(items(values)),
        "sum": add_up,
        "prod": multiply_all,
        "min": _extreme(builtins.min, sympy.Min),
        "max": _extreme(builtins.max, sympy.Max),
        "sorted": sort,
        "reversed": lambda values: items(values)[::-1],
        "list": lambda values=(): items(values),
        "tuple": lambda values=(): tuple(items(values)),
        "set": lambda values=(): {freeze(value) for value in items(values)},
        "dict": make_dict,
        "keys": lambda mapping: list(_require_dict(mapping)),
        "values": lambda mapping: list(_require_dict(mapping).values()),
        "items": lambda mapping: list(_require_dict(mapping).items()),
        "zip": lambda *lists: list(builtins.zip(*map(items, lists), strict=False)),
        "enumerate": lambda values, start=0: list(builtins.enumerate(items(values), start)),
        "map": lambda function, *lists: list(builtins.map(function, *map(items, lists))),
        "filter": lambda test, values: [value for value in items(values) if truth(test(value))],
        "any": lambda values: any(truth(value) for value in items(values)),
        "all": lambda values: all(truth(value) for value in items(values)),
        "abs": lambda value: abs(to_math(value, "abs")),
        "int": truncate,
        "round": round_to,
        "divmod": lambda a, b: divmod(to_math(a, "divmod"), to_math(b, "divmod")),
    }
)
