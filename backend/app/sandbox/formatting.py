"""Renders values as readable text and as LaTeX.

The text goes back to the model, which copies from it, so it is always complete: a result that does
not fit is an error with advice, never a truncated list.
"""

from collections.abc import Callable, Iterable
from typing import Any

import sympy
from sympy.matrices import MatrixBase
from sympy.printing.str import StrPrinter

from .errors import ExpressionError
from .limits import MAX_LATEX_LENGTH, MAX_TEXT_LENGTH
from .values import Function, Table, Text, describe, ordered

APPROXIMATE_DIGITS = 10
LATEX_ESCAPES = str.maketrans(
    {
        **{char: f"\\{char}" for char in "#$%&_{}"},
        "\\": r"\textbackslash{}",
        "^": r"\textasciicircum{}",
        "~": r"\textasciitilde{}",
    }
)
TOO_LONG = (
    f"The result is longer than {MAX_TEXT_LENGTH} characters. "
    "Ask for less: a slice such as sorted(v)[:20], a filter, len(...), or N(...) for a number."
)


def format_result(value: Any) -> tuple[str, str | None]:
    """Return the text and, when it is of reasonable size, the LaTeX form of a result."""
    if isinstance(value, Function):
        raise ExpressionError(
            f"The result is {describe(value)}, not a value. Call it with arguments."
        )
    if value in (sympy.nan, sympy.zoo):
        raise ExpressionError("The result is undefined, for example 0/0 or a divergent integral.")
    if isinstance(value, list | tuple | set | frozenset | dict) and len(value) > MAX_TEXT_LENGTH:
        raise ExpressionError(TOO_LONG)
    try:
        text = to_text(value) + _approximation(value)
        if len(text) > MAX_TEXT_LENGTH:
            raise ExpressionError(TOO_LONG)
        latex = to_latex(value)
    except RecursionError:
        raise ExpressionError("The result is nested too deeply to write out.") from None
    except ValueError as error:
        # Python refuses to print integers above sys.get_int_max_str_digits().
        if "integer string conversion" in str(error):
            raise ExpressionError(TOO_LONG) from None
        raise
    return text, latex if len(latex) <= MAX_LATEX_LENGTH else None


def _approximation(value: Any) -> str:
    """Append a decimal value to an exact one, for example ``sqrt(2) ≈ 1.414213562``."""
    is_exact_number = (
        isinstance(value, sympy.Expr)
        and value.is_number
        and value.is_finite
        and not value.is_Rational
        and not value.has(sympy.Float)
    )
    if not is_exact_number:
        return ""
    decimal = to_text(sympy.N(value, APPROXIMATE_DIGITS))
    return "" if decimal == to_text(value) else f" ≈ {decimal}"


def to_text(value: Any) -> str:
    match value:
        case Text():
            return value.value
        case Table():
            return _markdown_table(value)
        case MatrixBase():
            return to_text(value.tolist())
        case list() | range():
            return f"[{_join(value, to_text)}]"
        case tuple() | sympy.Tuple():
            return f"({_join(value, to_text)})"
        case set() | frozenset() | sympy.FiniteSet():
            return f"{{{_join(ordered(value), to_text)}}}" if value else "∅"
        case dict():
            pairs = (f"{to_text(key)}: {to_text(item)}" for key, item in value.items())
            return f"{{{', '.join(pairs)}}}"
        case sympy.Eq():
            return f"{to_text(value.lhs)} = {to_text(value.rhs)}"
        case sympy.Basic():
            return StrPrinter({"full_prec": False}).doprint(value)
        case None | bool() | int():
            return str(value)
        case Function():
            return value.name
        case _:
            raise ExpressionError("This result cannot be written out. Ask for a part of it.")


def to_latex(value: Any) -> str:
    match value:
        case Text():
            return _latex_text(value.value)
        case Table():
            return _latex_table(value)
        case list() | range():
            return rf"\left[{_join(value, to_latex)}\right]"
        case tuple() | sympy.Tuple():
            return rf"\left({_join(value, to_latex)}\right)"
        case set() | frozenset() | sympy.FiniteSet():
            return rf"\{{{_join(ordered(value), to_latex)}\}}" if value else r"\varnothing"
        case dict():
            pairs = (f"{to_latex(key)} : {to_latex(item)}" for key, item in value.items())
            return rf"\{{{', '.join(pairs)}\}}"
        case MatrixBase():
            return sympy.latex(value, mat_str="pmatrix", mat_delim="", full_prec=False)
        case sympy.Symbol() if " " in value.name or "-" in value.name:
            return _latex_text(value.name)
        case sympy.Basic():
            return sympy.latex(value, full_prec=False)
        case int() if not isinstance(value, bool):
            return str(value)
        case _:
            return _latex_text(to_text(value))


def _latex_text(text: str) -> str:
    return rf"\text{{{text.translate(LATEX_ESCAPES)}}}"


def _join(values: Iterable[Any], render: Callable[[Any], str]) -> str:
    return ", ".join(render(value) for value in values)


def _markdown_table(value: Table) -> str:
    rows = [[to_text(cell).replace("|", r"\|") for cell in row] for row in value.rows]
    headers = [to_text(header) for header in value.headers] or [" "] * len(rows[0])
    lines = [headers, ["---"] * len(headers), *rows]
    return "\n".join(f"| {' | '.join(line)} |" for line in lines)


def _latex_table(value: Table) -> str:
    width = len(value.headers or value.rows[0])
    body = [" & ".join(map(to_latex, row)) for row in value.rows]
    header = f"{' & '.join(map(to_latex, value.headers))} \\\\ \\hline " if value.headers else ""
    return rf"\begin{{array}}{{{'|'.join('c' * width)}}} {header}{r' \\ '.join(body)} \end{{array}}"
