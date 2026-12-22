"""Samples functions of x for plotting.

A point where the function has no real, finite value becomes ``None``, which breaks the curve. The
same happens at poles, so that tan(x) is not drawn with vertical lines.
"""

import math
import re
from collections.abc import Callable
from itertools import pairwise

import sympy

from .errors import ExpressionError
from .interpreter import Interpreter
from .values import describe, is_scalar

X = sympy.Symbol("x")
LEFT_SIDE = re.compile(r"^\s*(?:y|[a-z]\(x\))\s*==?")  # As in "y = x**2" or "f(x) = x**2".
MAX_MAGNITUDE = 1e12
POLE_BISECTIONS = 40

type Point = tuple[float, float | None]


def sample(expression: str, x_min: float, x_max: float, samples: int) -> list[Point]:
    try:
        function = _real_function(expression)
    except ExpressionError as error:
        raise ExpressionError(f"Cannot plot {expression[:80]!r}: {error}") from None
    step = (x_max - x_min) / (samples - 1)
    xs = [x_min + index * step for index in range(samples - 1)] + [x_max]
    points: list[Point] = [(x, function(x)) for x in xs]

    result = points[:1]
    for left, right in pairwise(points):
        if _is_pole_between(function, left, right):
            result.append(((left[0] + right[0]) / 2, None))
        result.append(right)
    return result


def _real_function(source: str) -> Callable[[float], float | None]:
    value = Interpreter().evaluate(LEFT_SIDE.sub("", source, count=1))
    if not is_scalar(value):
        raise ExpressionError(
            f"Only an expression in x can be plotted, not {describe(value)}. Example: x**2 - 1."
        )
    expression = sympy.sympify(value)
    if unknown := expression.free_symbols - {X}:
        names = ", ".join(sorted(symbol.name for symbol in unknown))
        raise ExpressionError(f"Only x may appear in a plot. Give a value for {names}.")

    def evaluate(x: float) -> float | None:
        try:
            result = complex(expression.evalf(subs={X: sympy.Float(x)}))
        except (TypeError, ValueError, ArithmeticError):
            return None
        is_real = abs(result.imag) <= 1e-9 * max(1.0, abs(result.real))
        return result.real if is_real and abs(result.real) <= MAX_MAGNITUDE else None

    return evaluate


def _is_pole_between(function: Callable[[float], float | None], left: Point, right: Point) -> bool:
    """Follow the sign change: at a zero the values shrink towards it, at a pole they grow."""
    (a, start), (b, end) = left, right
    if start is None or end is None or start * end >= 0:
        return False
    limit = 10 * max(abs(start), abs(end))
    for _ in range(POLE_BISECTIONS):
        middle = (a + b) / 2
        value = function(middle)
        if value is None or not math.isfinite(value) or abs(value) > limit:
            return True
        if value == 0:
            return False
        if value * start > 0:
            a = middle
        else:
            b = middle
    return False
