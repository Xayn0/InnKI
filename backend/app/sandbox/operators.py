"""Exact, size-checked operators.

They differ from Python's in four ways: ``1/2`` stays a fraction, equality of symbolic expressions
builds an equation, powers that would fill the memory are refused up front, and text or functions
are never operands.
"""

import ast
import operator
from collections.abc import Callable
from math import ceil
from typing import Any

import sympy
from sympy.core.relational import Relational
from sympy.logic.boolalg import BooleanAtom, BooleanFunction

from .errors import ExpressionError
from .limits import MAX_INTEGER_BITS, MAX_ITEMS
from .values import Function, Text, describe, freeze, is_scalar, items, simplify_integer


def binary(kind: type[ast.operator], left: Any, right: Any) -> Any:
    apply = BINARY_OPERATORS.get(kind)
    if apply is None:
        raise ExpressionError("Bit shifts are not available. Multiply by 2**n instead.")
    _check_operands(left, right)
    try:
        return simplify_integer(apply(left, right))
    except TypeError:
        hint = " Use ** for powers." if kind is ast.BitXor else ""
        raise ExpressionError(
            f"Cannot combine {describe(left)} and {describe(right)} that way.{hint}"
        ) from None


def unary(kind: type[ast.unaryop], operand: Any) -> Any:
    if kind is ast.Not:
        return not truth(operand)
    _check_operands(operand)
    try:
        return simplify_integer(UNARY_OPERATORS[kind](operand))
    except TypeError:
        raise ExpressionError(f"Cannot apply that sign to {describe(operand)}.") from None


def compare(kind: type[ast.cmpop], left: Any, right: Any) -> Any:
    """Return True or False when that is decidable, otherwise a symbolic equation or inequality."""
    match kind:
        case ast.Eq:
            return _equal(left, right)
        case ast.NotEq:
            result = _equal(left, right)
            return not result if isinstance(result, bool) else sympy.Ne(left, right)
        case ast.In:
            return _contains(left, right)
        case ast.NotIn:
            return not truth(_contains(left, right))
        case ast.Is | ast.IsNot:
            raise ExpressionError("Use == instead of 'is'.")
        case _:
            _check_operands(left, right)
            try:
                return _plain_truth(ORDERINGS[kind](left, right))
            except TypeError:
                raise ExpressionError(
                    f"Cannot compare {describe(left)} with {describe(right)}."
                ) from None


def truth(value: Any) -> bool:
    """Decide a condition. An open equation such as ``a == b`` counts as "same expression"."""
    match value:
        case sympy.Eq():
            return bool(value.lhs == value.rhs)
        case sympy.Ne():
            return bool(value.lhs != value.rhs)
        case Relational() | BooleanFunction():
            raise ExpressionError(
                f"Cannot decide whether {value} holds, because it contains symbols."
            )
        case Function():
            raise ExpressionError(f"Call {describe(value)} to use it as a condition.")
        case _:
            return bool(value)


def _check_operands(*values: Any) -> None:
    for value in values:
        if value is None or isinstance(value, Function | Text):
            raise ExpressionError(f"Cannot calculate with {describe(value)}.")


def _add(left: Any, right: Any) -> Any:
    if isinstance(left, list | tuple) and isinstance(right, list | tuple):
        return [*left, *right]
    return left + right


def _multiply(left: Any, right: Any) -> Any:
    if isinstance(right, list | tuple):
        left, right = right, left
    if isinstance(left, list | tuple) and isinstance(right, int):
        if len(left) * right > MAX_ITEMS:
            raise ExpressionError(f"That list would have more than {MAX_ITEMS} elements.")
        return left * right
    _check_integer_size(_bit_size(left) + _bit_size(right))
    return left * right


def _divide(left: Any, right: Any) -> Any:
    _check_divisor(right)
    if isinstance(left, int) and isinstance(right, int):
        return sympy.Rational(left, right)
    return left / right


def _floor_divide(left: Any, right: Any) -> Any:
    _check_divisor(right)
    return left // right


def _modulo(left: Any, right: Any) -> Any:
    _check_divisor(right)
    return left % right


def _power(base: Any, exponent: Any) -> Any:
    if isinstance(base, int | sympy.Rational) and isinstance(exponent, int | sympy.Rational):
        if base == 0 and exponent < 0:
            raise ExpressionError("Division by zero.")
        if abs(base) > 1 or isinstance(base, sympy.Rational):
            _check_integer_size(_bit_size(base) * ceil(abs(exponent)))
        # SymPy keeps 2**-1 exact where Python would answer with a float.
        return sympy.sympify(base) ** exponent
    return base**exponent


def _check_divisor(value: Any) -> None:
    if isinstance(value, int | sympy.Expr) and value == 0:
        raise ExpressionError("Division by zero.")


def _bit_size(value: Any) -> int:
    match value:
        case int():
            return value.bit_length()
        case sympy.Rational():
            return max(int(value.p).bit_length(), int(value.q).bit_length())
        case _:
            return 0


def _check_integer_size(bits: int) -> None:
    if bits > MAX_INTEGER_BITS:
        raise ExpressionError(
            "That number is too large to write out. "
            "For modular arithmetic use pow(base, exponent, modulus)."
        )


def _equal(left: Any, right: Any) -> Any:
    if isinstance(left, int) and isinstance(right, int):
        return left == right
    if is_scalar(left) and is_scalar(right):
        return _plain_truth(sympy.Eq(left, right))
    return bool(left == right)


def _contains(element: Any, container: Any) -> Any:
    match container:
        case sympy.Set():
            _check_operands(element)
            return _plain_truth(container.contains(element))
        case set() | frozenset() | dict() | range():
            return freeze(element) in container
        case _:
            return element in items(container)


def _plain_truth(value: Any) -> Any:
    return bool(value) if isinstance(value, BooleanAtom) else value


BINARY_OPERATORS: dict[type[ast.operator], Callable[[Any, Any], Any]] = {
    ast.Add: _add,
    ast.Sub: operator.sub,
    ast.Mult: _multiply,
    ast.Div: _divide,
    ast.FloorDiv: _floor_divide,
    ast.Mod: _modulo,
    ast.Pow: _power,
    ast.MatMult: operator.matmul,
    ast.BitAnd: operator.and_,
    ast.BitOr: operator.or_,
    ast.BitXor: operator.xor,
}

UNARY_OPERATORS: dict[type[ast.unaryop], Callable[[Any], Any]] = {
    ast.UAdd: operator.pos,
    ast.USub: operator.neg,
    ast.Invert: operator.invert,
}

ORDERINGS: dict[type[ast.cmpop], Callable[[Any, Any], Any]] = {
    ast.Lt: operator.lt,
    ast.LtE: operator.le,
    ast.Gt: operator.gt,
    ast.GtE: operator.ge,
}
