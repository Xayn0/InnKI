r"""Repairs the few Markdown and LaTeX mistakes models make that would break rendering.

Each fix is applied only where the original could not have been intended.
"""

import re

from app.agent.tools.base import ToolInputError

# `"\frac"` inside JSON decodes to a form feed followed by "rac". These control characters never
# belong in Markdown, so each one stands for a LaTeX command that lost its backslash.
# (`\n` could be a real line break, so `\nabla` and `\neq` cannot be told apart and stay as is.)
_LOST_COMMANDS = {"\f": r"\f", "\b": r"\b", "\v": r"\v"}
_LOST_TAB = re.compile(r"\t(?=[a-z])")  # \times, \text, \theta, \to
_LOST_RETURN = re.compile(r"\r(?=[a-z])")  # \rightarrow, \rho, \rangle

# The renderer only knows $ and $$ as math delimiters.
_DISPLAY_MATH = re.compile(r"\\\[(.+?)\\\]", re.DOTALL)
_INLINE_MATH = re.compile(r"\\\((.+?)\\\)", re.DOTALL)

_CODE = re.compile(r"```.*?```|`[^`\n]*`", re.DOTALL)
_DOLLAR = re.compile(r"(?<!\\)\$")
_TABLE_ROW = re.compile(r"^[ ]*\|.*\|[ ]*$", re.MULTILINE)
_MATH_SPAN = re.compile(r"(?<!\\)\$[^$\n]+\$")


def clean_markdown(source: str) -> str:
    """Return `source` ready to render. Raise ToolInputError when it cannot be repaired."""
    text = source.replace("\r\n", "\n")
    for control_character, command in _LOST_COMMANDS.items():
        text = text.replace(control_character, command)
    text = _LOST_TAB.sub(lambda _: r"\t", text)
    text = _LOST_RETURN.sub(lambda _: r"\r", text)
    text = _DISPLAY_MATH.sub(lambda match: f"$${match[1]}$$", text)
    text = _INLINE_MATH.sub(lambda match: f"${match[1].strip()}$", text)
    text = _TABLE_ROW.sub(_protect_pipes, text).strip()

    if not text:
        raise ToolInputError("`markdown` is empty.")
    if len(_DOLLAR.findall(_CODE.sub("", text))) % 2:
        raise ToolInputError(
            "`markdown` has an unclosed $. Close every $...$ and $$...$$, and write a literal "
            r"dollar sign as \$."
        )
    return text


def _protect_pipes(row: re.Match[str]) -> str:
    """Inside a table, `|` ends the cell even in math, so `$|x|$` has to be spelled out."""
    return _MATH_SPAN.sub(
        lambda span: span[0].replace(r"\|", r"\Vert ").replace("|", r"\vert "), row[0]
    )
