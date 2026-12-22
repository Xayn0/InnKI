"""Integers: divisibility, primes, modular arithmetic and counting sequences."""

import ast
from collections.abc import Callable
from typing import Any

import sympy
from sympy import ntheory
from sympy.functions.combinatorial import numbers
from sympy.ntheory.modular import crt

from ..errors import ExpressionError
from ..limits import MAX_SEQUENCE_INDEX
from ..operators import binary
from ..values import from_quoted
from .gate import math_functions, whole_number

DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz"
MAX_PRIME_SEARCH = 1_000_000


def _up_to(maximum: int, function: Callable[..., Any]) -> Callable[..., Any]:
    """Refuse an index so large that the result could not be shown anyway."""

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
    """Primes p with start <= p < stop."""
    start = whole_number(start, "The start", 0, MAX_PRIME_SEARCH)
    stop = whole_number(stop, "The end", 0, MAX_PRIME_SEARCH)
    return list(sympy.primerange(start, stop))


def solve_congruences(moduli: Any, remainders: Any) -> Any:
    """Chinese remainder theorem. Returns (solution, combined modulus)."""
    solution = crt(moduli, remainders)
    if solution is None:
        raise ExpressionError("These congruences have no common solution.")
    return tuple(int(value) for value in solution)


def to_base(number: Any, base: Any) -> Any:
    """Write a whole number in another base, for example to_base(10, 2) is 1010."""
    base = whole_number(base, "The base", 2, 36)
    if not isinstance(number, int) or isinstance(number, bool):
        raise ExpressionError("to_base needs a whole number.")
    sign, *digits = ntheory.digits(number, base)
    text = "".join(DIGITS[digit] for digit in digits)
    return from_quoted(f"-{text}" if sign < 0 else text)


FUNCTIONS = math_functions(
    {
        "gcd": sympy.gcd,
        "lcm": sympy.lcm,
        "gcdex": sympy.gcdex,
        "factorint": sympy.factorint,
        "primefactors": sympy.primefactors,
        "divisors": sympy.divisors,
        "divisor_count": sympy.divisor_count,
        "divisor_sigma": sympy.divisor_sigma,
        "totient": sympy.totient,
        "mobius": sympy.mobius,
        "isprime": sympy.isprime,
        "nextprime": sympy.nextprime,
        "prevprime": sympy.prevprime,
        "prime": _up_to(MAX_PRIME_SEARCH, sympy.prime),
        "primepi": sympy.primepi,
        "primerange": primes_between,
        "pow": power,
        "mod_inverse": sympy.mod_inverse,
        "crt": solve_congruences,
        "sqrt_mod": sympy.sqrt_mod,
        "n_order": sympy.n_order,
        "primitive_root": sympy.primitive_root,
        "to_base": to_base,
        "factorial": _up_to(MAX_SEQUENCE_INDEX, sympy.factorial),
        "binomial": _up_to(MAX_SEQUENCE_INDEX, sympy.binomial),
        "fibonacci": _up_to(MAX_SEQUENCE_INDEX, sympy.fibonacci),
        "lucas": _up_to(MAX_SEQUENCE_INDEX, sympy.lucas),
        "catalan": _up_to(MAX_SEQUENCE_INDEX, sympy.catalan),
        "harmonic": _up_to(MAX_SEQUENCE_INDEX, sympy.harmonic),
        "bell": _up_to(500, sympy.bell),
        "stirling": _up_to(500, numbers.stirling),
        "npartitions": _up_to(MAX_SEQUENCE_INDEX, sympy.npartitions),
    }
)
