r"""Repairs the few Markdown and LaTeX mistakes models make that would break rendering.

Each fix is applied only where the original could not have been intended.
"""

import re
from itertools import pairwise

from app.agent.protocol import AnswerStyle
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
# A line that starts something other than a paragraph.
_BLOCK_START = re.compile(r"\||#|>|[-*+] |\d+[.)] |\$\$|```")


def clean_markdown(source: str, style: AnswerStyle = "typed") -> str:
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
    return _keep_line_breaks(text) if style == "handwriting" else text


def _keep_line_breaks(text: str) -> str:
    """Written by hand, every line stands on its own. Markdown would join the lines of a paragraph,
    unless they end in two spaces.
    """
    lines = text.split("\n")
    for i, (line, next_line) in enumerate(pairwise(lines)):
        if _is_paragraph(line) and _is_paragraph(next_line):
            lines[i] = f"{line.rstrip()}  "
    return "\n".join(lines)


def _is_paragraph(line: str) -> bool:
    return bool(line.strip()) and not _BLOCK_START.match(line.lstrip())


def _protect_pipes(row: re.Match[str]) -> str:
    """Inside a table, `|` ends the cell even in math, so `$|x|$` has to be spelled out."""
    return _MATH_SPAN.sub(
        lambda span: span[0].replace(r"\|", r"\Vert ").replace("|", r"\vert "), row[0]
    )
