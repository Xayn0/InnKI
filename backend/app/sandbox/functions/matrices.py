"""Matrices and vectors in function form: ``det(M)`` instead of ``M.det()``.

Every function accepts a ``Matrix`` or a plain list of rows, and returns immutable matrices so that
results can be put in sets.
"""

from collections.abc import Callable
from typing import Any

import sympy
from sympy.matrices import MatrixBase

from ..errors import ExpressionError
from ..limits import MAX_MATRIX_ENTRIES
from ..values import Function, to_math
from .gate import helper_functions, whole_number


def matrix(*arguments: Any) -> Any:
    """``Matrix(rows)``, ``Matrix(column)`` or ``Matrix(rows, columns, lambda i, j: ...)``."""
    match arguments:
        case (MatrixBase() | list() | tuple() as rows,):
            return _checked(rows)
        case (int() as height, int() as width, Function() as entry):
            _check_size(height, width)
            return _checked([[entry(i, j) for j in range(width)] for i in range(height)])
        case (int() as height, int() as width, list() | tuple() as entries):
            _check_size(height, width)
            return sympy.ImmutableMatrix(height, width, to_math(entries, "Matrix"))
        case _:
            raise ExpressionError("Write Matrix([[1, 2], [3, 4]]).")


def _checked(rows: Any) -> Any:
    if not isinstance(rows, MatrixBase | list | tuple):
        raise ExpressionError("Expected a matrix such as Matrix([[1, 2], [3, 4]]).")
    result = sympy.ImmutableMatrix(to_math(rows, "Matrix"))
    _check_size(*result.shape)
    return result


def _check_size(height: int, width: int) -> None:
    if height < 0 or width < 0 or height * width > MAX_MATRIX_ENTRIES:
        raise ExpressionError(f"A matrix can have at most {MAX_MATRIX_ENTRIES} entries.")


def _on_matrix(operation: Callable[..., Any]) -> Callable[..., Any]:
    """Convert the first argument to a matrix and check the others."""

    def call(rows: Any, *arguments: Any) -> Any:
        return operation(_checked(rows), *(to_math(argument, "Matrix") for argument in arguments))

    return call


def _on_two_vectors(operation: Callable[[Any, Any], Any]) -> Callable[[Any, Any], Any]:
    return lambda left, right: operation(_checked(left), _checked(right))


def identity(size: Any) -> Any:
    return sympy.ImmutableMatrix(sympy.eye(whole_number(size, "The size", 0, 50)))


def _filled(value: int) -> Callable[..., Any]:
    def call(height: Any, width: Any = None) -> Any:
        height = whole_number(height, "The number of rows", 0, MAX_MATRIX_ENTRIES)
        width = whole_number(
            height if width is None else width, "The number of columns", 0, MAX_MATRIX_ENTRIES
        )
        _check_size(height, width)
        return sympy.ImmutableMatrix(height, width, [value] * (height * width))

    return call


def diagonal(*entries: Any) -> Any:
    if len(entries) == 1 and isinstance(entries[0], list | tuple):
        entries = tuple(entries[0])
    _check_size(len(entries), len(entries))
    return sympy.ImmutableMatrix(sympy.diag(*to_math(entries, "diag")))


def inverse(m: Any) -> Any:
    if not m.is_square:
        raise ExpressionError("Only square matrices have an inverse.")
    if sympy.simplify(m.det()) == 0:
        raise ExpressionError("This matrix is not invertible: its determinant is 0.")
    return m.inv().applyfunc(sympy.simplify)


def jacobian(functions: Any, variables: Any) -> Any:
    return _checked(functions).jacobian(_checked(variables))


def gradient(expression: Any, variables: Any) -> Any:
    checked = to_math(expression, "gradient")
    return sympy.ImmutableMatrix([sympy.diff(checked, v) for v in to_math(variables, "gradient")])


def hessian(expression: Any, variables: Any) -> Any:
    checked = to_math(expression, "hessian")
    return sympy.ImmutableMatrix(sympy.hessian(checked, to_math(variables, "hessian")))


FUNCTIONS = helper_functions(
    {
        "Matrix": matrix,
        "eye": identity,
        "zeros": _filled(0),
        "ones": _filled(1),
        "diag": diagonal,
        "det": _on_matrix(lambda m: m.det()),
        "inverse": _on_matrix(inverse),
        "transpose": _on_matrix(lambda m: m.T),
        "trace": _on_matrix(lambda m: m.trace()),
        "rref": _on_matrix(lambda m: m.rref()[0]),
        "pivots": _on_matrix(lambda m: list(m.rref()[1])),
        "rank": _on_matrix(lambda m: m.rank()),
        "nullspace": _on_matrix(lambda m: m.nullspace()),
        "columnspace": _on_matrix(lambda m: m.columnspace()),
        "rowspace": _on_matrix(lambda m: m.rowspace()),
        "eigenvals": _on_matrix(lambda m: m.eigenvals()),
        "eigenvects": _on_matrix(lambda m: m.eigenvects()),
        "diagonalize": _on_matrix(lambda m: m.diagonalize()),
        "charpoly": _on_matrix(lambda m, x: m.charpoly(x).as_expr()),
        "adjugate": _on_matrix(lambda m: m.adjugate()),
        "lu": _on_matrix(lambda m: m.LUdecomposition()[:2]),
        "qr": _on_matrix(lambda m: m.QRdecomposition()),
        "norm": _on_matrix(lambda m: m.norm()),
        "dot": _on_two_vectors(lambda a, b: a.dot(b)),
        "cross": _on_two_vectors(lambda a, b: a.cross(b)),
        "jacobian": jacobian,
        "gradient": gradient,
        "hessian": hessian,
    }
)
