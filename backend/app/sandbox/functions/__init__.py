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
