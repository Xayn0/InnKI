"""The curated namespace (Registry pattern): every name an expression can use.

A function is available when it is listed in one of these modules, and not otherwise. Before adding
one, check that it neither calls a callback nor parses a string it receives.
"""

from . import algebra, collection, combinatorics, graphs, matrices, number_theory
from .algebra import CONSTANTS
from .gate import math_function

FUNCTIONS = {
    **algebra.FUNCTIONS,
    **matrices.FUNCTIONS,
    **number_theory.FUNCTIONS,
    **collection.FUNCTIONS,
    **combinatorics.FUNCTIONS,
    **graphs.FUNCTIONS,
}

__all__ = ["CONSTANTS", "FUNCTIONS", "math_function"]
