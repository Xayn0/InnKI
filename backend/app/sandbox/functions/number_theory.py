import ast
from collections.abc import Callable
from typing import Any

import sympy
from sympy import ntheory
from sympy.functions.combinatorial import numbers
from sympy.ntheory.modular import crt

from ..operators import binary
from ..values import MAX_SEQUENCE_INDEX, ExpressionError, from_quoted
from .gate import math_functions, whole_number

DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz"
MAX_PRIME_SEARCH = 1_000_000


def _up_to(maximum: int, function: Callable[..., Any]) -> Callable[..., Any]:

    def call(n: Any, *rest: Any) -> Any:
        if isinstance(n, int) and n > maximum:
            raise ExpressionError(f"The argument is too large; the maximum is {maximum}.")
        return function(n, *rest)

    return call


def power(base: Any, exponent: Any, modulus: Any = None) -> Any:
    if modulus is None:
        return binary(ast.Pow, base, exponent)
    if not all(isinstance(value, int) for value in (base, exponent, modulus)):
        raise ExpressionError("pow with a modulus needs whole numbers.")
    return pow(base, exponent, modulus)


def primes_between(start: Any, stop: Any) -> list[int]:
    start = whole_number(start, "The start", 0, MAX_PRIME_SEARCH)
    stop = whole_number(stop, "The end", 0, MAX_PRIME_SEARCH)
    return list(sympy.primerange(start, stop))


def solve_congruences(moduli: Any, remainders: Any) -> Any:
    solution = crt(moduli, remainders)
    if solution is None:
        raise ExpressionError("These congruences have no common solution.")
    return tuple(int(value) for value in solution)


def to_base(number: Any, base: Any) -> Any:
    base = whole_number(base, "The base", 2, 36)
    if not isinstance(number, int) or isinstance(number, bool):
        raise ExpressionError("to_base needs a whole number.")
    sign, *digits = ntheory.digits(number, base)
    text = "".join(DIGITS[digit] for digit in digits)
    return from_quoted(f"-{text}" if sign < 0 else text)


_DIRECT_SYMPY = (
    "gcd",
    "lcm",
    "gcdex",
    "factorint",
    "primefactors",
    "divisors",
    "divisor_count",
    "divisor_sigma",
    "totient",
    "mobius",
    "isprime",
    "nextprime",
    "prevprime",
    "primepi",
    "mod_inverse",
    "sqrt_mod",
    "n_order",
    "primitive_root",
)

FUNCTIONS = math_functions(
    {
        **{name: getattr(sympy, name) for name in _DIRECT_SYMPY},
        **{
            name: _up_to(MAX_SEQUENCE_INDEX, getattr(sympy, name))
            for name in (
                "factorial",
                "binomial",
                "fibonacci",
                "lucas",
                "catalan",
                "harmonic",
                "npartitions",
            )
        },
        "prime": _up_to(MAX_PRIME_SEARCH, sympy.prime),
        "primerange": primes_between,
        "pow": power,
        "crt": solve_congruences,
        "to_base": to_base,
        "bell": _up_to(500, sympy.bell),
        "stirling": _up_to(500, numbers.stirling),
    }
)
