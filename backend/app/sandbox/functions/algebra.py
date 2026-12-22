"""Constants, elementary functions, algebra, calculus and equation solving."""

from typing import Any

import mpmath
import sympy
from sympy.matrices import MatrixBase

from ..errors import ExpressionError
from ..limits import MAX_PRECISION_DIGITS
from ..values import Text, describe, is_scalar, to_math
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
    """``subs(e, x, 2)`` or ``subs(e, {x: 2, y: 3})``."""
    if len(replacement) == 1 and isinstance(replacement[0], dict | list):
        return sympy.sympify(expression).subs(replacement[0])
    if len(replacement) == 2:
        return sympy.sympify(expression).subs(*replacement)
    raise ExpressionError("Write subs(expression, x, 2) or subs(expression, {x: 2, y: 3}).")


def numeric(value: Any, digits: Any = 15) -> Any:
    """Evaluate to decimals, element by element for collections."""
    digits = whole_number(digits, "The number of digits", 1, MAX_PRECISION_DIGITS)
    match value:
        case list() | tuple() | set() | frozenset():
            return type(value)(numeric(item, digits) for item in value)
        case dict():
            # Counts, such as the multiplicities from eigenvals, stay whole.
            return {
                _unless_whole(key, digits): _unless_whole(v, digits) for key, v in value.items()
            }
        case _:
            return _without_rounding_noise(sympy.N(to_math(value, "N"), digits), digits)


def _without_rounding_noise(value: Any, digits: int) -> Any:
    """Drop the tiny imaginary part that rounding leaves on a real root, and vice versa.

    SymPy's own ``chop`` option would also turn a genuine exp(-100) into 0.
    """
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
    """Two-sided by default, unlike SymPy, whose default quietly means "from the right"."""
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
    """Find one root near ``guess``.

    SymPy's ``nsolve`` generates and executes Python source, so this evaluates the expression tree
    instead.
    """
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
    """Decide whether two values are mathematically equal, for checking someone's work."""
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
    """Coefficients from the highest power down."""
    return sympy.Poly(expression, variable).all_coeffs()


def laplace(expression: Any, time: Any, frequency: Any) -> Any:
    return sympy.laplace_transform(expression, time, frequency, noconds=True)


FUNCTIONS = {
    **math_functions(
        {
            # Elementary functions
            "sqrt": sympy.sqrt,
            "cbrt": sympy.cbrt,
            "root": sympy.root,
            "real_root": sympy.real_root,
            "exp": sympy.exp,
            "log": sympy.log,
            "ln": sympy.log,
            "sin": sympy.sin,
            "cos": sympy.cos,
            "tan": sympy.tan,
            "cot": sympy.cot,
            "sec": sympy.sec,
            "csc": sympy.csc,
            "asin": sympy.asin,
            "acos": sympy.acos,
            "atan": sympy.atan,
            "atan2": sympy.atan2,
            "sinh": sympy.sinh,
            "cosh": sympy.cosh,
            "tanh": sympy.tanh,
            "asinh": sympy.asinh,
            "acosh": sympy.acosh,
            "atanh": sympy.atanh,
            "Abs": sympy.Abs,
            "sign": sympy.sign,
            "floor": sympy.floor,
            "ceiling": sympy.ceiling,
            "ceil": sympy.ceiling,
            "Min": sympy.Min,
            "Max": sympy.Max,
            "re": sympy.re,
            "im": sympy.im,
            "conjugate": sympy.conjugate,
            "arg": sympy.arg,
            "gamma": sympy.gamma,
            "beta": sympy.beta,
            "zeta": sympy.zeta,
            "erf": sympy.erf,
            "Heaviside": sympy.Heaviside,
            "Piecewise": sympy.Piecewise,
            "Rational": sympy.Rational,
            # Rewriting
            "simplify": sympy.simplify,
            "expand": sympy.expand,
            "cancel": sympy.cancel,
            "together": sympy.together,
            "apart": sympy.apart,
            "collect": sympy.collect,
            "trigsimp": sympy.trigsimp,
            "expand_trig": sympy.expand_trig,
            "powsimp": sympy.powsimp,
            "radsimp": sympy.radsimp,
            "logcombine": sympy.logcombine,
            "expand_log": sympy.expand_log,
            "subs": substitute,
            # Polynomials
            "degree": sympy.degree,
            "coeffs": coefficients,
            "roots": sympy.roots,
            "quo": sympy.quo,
            "rem": sympy.rem,
            "discriminant": sympy.discriminant,
            "resultant": sympy.resultant,
            # Calculus
            "diff": sympy.diff,
            "integrate": sympy.integrate,
            "series": sympy.series,
            "summation": sympy.summation,
            "product": sympy.product,
            "residue": sympy.residue,
            "laplace_transform": laplace,
            # Equations and logic
            "Eq": equation,
            "Ne": sympy.Ne,
            "And": sympy.And,
            "Or": sympy.Or,
            "Not": sympy.Not,
            "Implies": sympy.Implies,
            "simplify_logic": sympy.simplify_logic,
            "solveset": sympy.solveset,
            "linsolve": sympy.linsolve,
            "nonlinsolve": sympy.nonlinsolve,
            "rsolve": sympy.rsolve,
            "nsolve": solve_numerically,
            "is_equal": is_equal,
            # Sets
            "Interval": sympy.Interval,
            "FiniteSet": sympy.FiniteSet,
            "Union": sympy.Union,
            "Intersection": sympy.Intersection,
        }
    ),
    "factor": math_function("factor", sympy.factor, keywords=("modulus", "extension")),
    "solve": math_function("solve", sympy.solve, keywords=("dict",)),
    "dsolve": math_function("dsolve", sympy.dsolve, keywords=("ics",)),
    **helper_functions({"N": numeric, "limit": limit}),
}
