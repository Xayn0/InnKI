from typing import Any

import mpmath
import sympy
from sympy.matrices import MatrixBase

from ..values import MAX_PRECISION_DIGITS, ExpressionError, Text, describe, is_scalar, to_math
from .gate import helper_functions, math_function, math_functions, whole_number

CONSTANTS = {
    "pi": sympy.pi,
    "E": sympy.E,
    "I": sympy.I,
    "oo": sympy.oo,
    "inf": sympy.oo,
    "Naturals": sympy.S.Naturals,
    "Naturals0": sympy.S.Naturals0,
    "Integers": sympy.S.Integers,
    "Rationals": sympy.S.Rationals,
    "Reals": sympy.S.Reals,
    "Complexes": sympy.S.Complexes,
    "EmptySet": sympy.S.EmptySet,
}


def substitute(expression: Any, *replacement: Any) -> Any:
    if len(replacement) == 1 and isinstance(replacement[0], dict | list):
        return sympy.sympify(expression).subs(replacement[0])
    if len(replacement) == 2:
        return sympy.sympify(expression).subs(*replacement)
    raise ExpressionError("Write subs(expression, x, 2) or subs(expression, {x: 2, y: 3}).")


def numeric(value: Any, digits: Any = 15) -> Any:
    digits = whole_number(digits, "The number of digits", 1, MAX_PRECISION_DIGITS)
    match value:
        case list() | tuple() | set() | frozenset():
            return type(value)(numeric(item, digits) for item in value)
        case dict():
            return {
                _unless_whole(key, digits): _unless_whole(v, digits) for key, v in value.items()
            }
        case _:
            return _without_rounding_noise(sympy.N(to_math(value, "N"), digits), digits)


def _without_rounding_noise(value: Any, digits: int) -> Any:
    if not isinstance(value, sympy.Expr) or not value.is_number or value.is_real is not False:
        return value
    real, imaginary = value.as_real_imag()
    if abs(imaginary) < abs(real) * sympy.Float(10) ** -digits:
        return real
    if abs(real) < abs(imaginary) * sympy.Float(10) ** -digits:
        return imaginary * sympy.I
    return value


def _unless_whole(value: Any, digits: int) -> Any:
    return value if isinstance(value, int) else numeric(value, digits)


def limit(expression: Any, variable: Any, target: Any, side: Any = None) -> Any:
    arguments = [to_math(value, "limit") for value in (expression, variable, target)]
    if isinstance(side, Text) and side.value in ("+", "-"):
        return sympy.limit(*arguments, side.value)
    if side is not None:
        raise ExpressionError("The side of a limit is '+' or '-'.")
    from_right = sympy.limit(*arguments, "+")
    if sympy.sympify(arguments[2]).is_infinite:
        return from_right
    from_left = sympy.limit(*arguments, "-")
    if from_left != from_right:
        raise ExpressionError(
            f"The limit does not exist: {from_left} from the left, {from_right} from the right."
        )
    return from_right


def solve_numerically(equation: Any, variable: Any, guess: Any) -> Any:
    if isinstance(equation, sympy.Eq):
        equation = equation.lhs - equation.rhs
    if not isinstance(equation, sympy.Expr) or equation.free_symbols != {variable}:
        raise ExpressionError("nsolve needs one equation in one variable: nsolve(cos(x) - x, x, 1)")

    def evaluate(value: Any) -> Any:
        return mpmath.mpmathify(equation.evalf(subs={variable: sympy.sympify(value)}))

    try:
        root = mpmath.findroot(evaluate, mpmath.mpmathify(sympy.N(guess)))
    except (ValueError, ZeroDivisionError):
        raise ExpressionError("nsolve found no root from that guess. Try another one.") from None
    return sympy.sympify(root)


def is_equal(left: Any, right: Any) -> bool:
    if isinstance(left, MatrixBase) and isinstance(right, MatrixBase):
        return left.shape == right.shape and is_equal(left.flat(), right.flat())
    if isinstance(left, list | tuple) and isinstance(right, list | tuple):
        return len(left) == len(right) and all(map(is_equal, left, right))
    if not (is_scalar(left) and is_scalar(right)):
        if type(left) is not type(right):
            raise ExpressionError(f"Cannot compare {describe(left)} with {describe(right)}.")
        return bool(left == right)
    difference = sympy.simplify(sympy.sympify(left) - right)
    verdict = True if difference == 0 else difference.equals(0)
    if verdict is None:
        raise ExpressionError(f"Could not decide; the difference simplifies to {difference}.")
    return bool(verdict)


def equation(left: Any, right: Any = 0) -> Any:
    return sympy.Eq(left, right)


def coefficients(expression: Any, variable: Any) -> list[Any]:
    return sympy.Poly(expression, variable).all_coeffs()


def laplace(expression: Any, time: Any, frequency: Any) -> Any:
    return sympy.laplace_transform(expression, time, frequency, noconds=True)


_DIRECT_SYMPY = (
    "sqrt",
    "cbrt",
    "root",
    "real_root",
    "exp",
    "log",
    "sin",
    "cos",
    "tan",
    "cot",
    "sec",
    "csc",
    "asin",
    "acos",
    "atan",
    "atan2",
    "sinh",
    "cosh",
    "tanh",
    "asinh",
    "acosh",
    "atanh",
    "Abs",
    "sign",
    "floor",
    "ceiling",
    "Min",
    "Max",
    "re",
    "im",
    "conjugate",
    "arg",
    "gamma",
    "beta",
    "zeta",
    "erf",
    "Heaviside",
    "Piecewise",
    "Rational",
    "simplify",
    "expand",
    "cancel",
    "together",
    "apart",
    "collect",
    "trigsimp",
    "expand_trig",
    "powsimp",
    "radsimp",
    "logcombine",
    "expand_log",
    "degree",
    "roots",
    "quo",
    "rem",
    "discriminant",
    "resultant",
    "diff",
    "integrate",
    "series",
    "summation",
    "product",
    "residue",
    "Ne",
    "And",
    "Or",
    "Not",
    "Implies",
    "simplify_logic",
    "solveset",
    "linsolve",
    "nonlinsolve",
    "rsolve",
    "Interval",
    "FiniteSet",
    "Union",
    "Intersection",
)

FUNCTIONS = {
    **math_functions(
        {
            **{name: getattr(sympy, name) for name in _DIRECT_SYMPY},
            "ln": sympy.log,
            "ceil": sympy.ceiling,
            "subs": substitute,
            "coeffs": coefficients,
            "laplace_transform": laplace,
            "Eq": equation,
            "nsolve": solve_numerically,
            "is_equal": is_equal,
        }
    ),
    "factor": math_function("factor", sympy.factor, keywords=("modulus", "extension")),
    "solve": math_function("solve", sympy.solve, keywords=("dict",)),
    "dsolve": math_function("dsolve", sympy.dsolve, keywords=("ics",)),
    **helper_functions({"N": numeric, "limit": limit}),
}
