r"""Repairs the few Markdown and LaTeX mistakes models make that would break rendering.

Each fix is applied only where the original could not have been intended.
"""

import re
from collections.abc import Callable

from app.agent.protocol import AnswerStyle
from app.agent.tools.base import ToolInputError

# `"\frac"` inside JSON decodes to a form feed followed by "rac". These control characters never
# belong in Markdown, so each one stands for a LaTeX command that lost its backslash.
# (`\n` could be a real line break, so `\nabla` and `\neq` cannot be told apart and stay as is.)
_LOST_COMMANDS = {"\f": r"\f", "\b": r"\b", "\v": r"\v"}
_LOST_TAB = re.compile(r"\t(?=[a-z])")  # \times, \text, \theta, \to
_LOST_RETURN = re.compile(r"\r(?=[a-z])")  # \rightarrow, \rho, \rangle

# The renderer only knows $ and $$ as math delimiters. Scan linearly and ignore `\\[` / `\\(`
# (which are LaTeX line breaks like `\\[4pt]`) so malformed openings cannot freeze the event loop.
_DISPLAY_MATH = re.compile(r"(?<!\\)\\\[((?:(?!(?<!\\)\\\[).)+?)\\\]", re.DOTALL)
_INLINE_MATH = re.compile(r"(?<!\\)\\\(((?:(?!(?<!\\)\\\().)+?)\\\)", re.DOTALL)

_CODE = re.compile(r"```.*?```|`[^`\n]*`", re.DOTALL)
_CODE_OR_MATH = re.compile(r"```.*?```|`[^`\n]*`|\$\$.*?\$\$|(?<!\\)\$[^$\n]+\$", re.DOTALL)
_HTML_COLOR = re.compile(
    r"\\textcolor\s*\[html\]\s*\{#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})\}", re.IGNORECASE
)
_STRAY_COLOR_SPACE = re.compile(r"(\\textcolor\{[^{}]+\}\{[^{}]+\})\\(?=[ \t])")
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
    text = _map_outside(_CODE, text, _normalize_html_color)
    text = _map_outside(_CODE_OR_MATH, text, _strip_color_space_escape)
    text = _TABLE_ROW.sub(_protect_pipes, text).strip()

    if not text:
        raise ToolInputError("`markdown` is empty.")
    if len(_DOLLAR.findall(_CODE.sub("", text))) % 2:
        raise ToolInputError(
            "`markdown` has an unclosed $. Close every $...$ and $$...$$, and write a literal "
            r"dollar sign as \$."
        )
    return _keep_line_breaks(text) if style == "handwriting" else text


def _map_outside(pattern: re.Pattern[str], text: str, transform: Callable[[str], str]) -> str:
    parts: list[str] = []
    cursor = 0
    for match in pattern.finditer(text):
        parts.append(transform(text[cursor : match.start()]))
        parts.append(match[0])
        cursor = match.end()
    parts.append(transform(text[cursor:]))
    return "".join(parts)


def _normalize_html_color(text: str) -> str:
    return _HTML_COLOR.sub(lambda match: rf"\textcolor{{#{match[1]}}}", text)


def _strip_color_space_escape(text: str) -> str:
    return _STRAY_COLOR_SPACE.sub(r"\1", text)


def _strip_hard_break(line: str) -> str:
    stripped = line.rstrip()
    if stripped.endswith("\\") and not stripped.endswith("\\\\"):
        return stripped[:-1].rstrip()
    return line


def _keep_line_breaks(text: str) -> str:
    """Written by hand, every line stands on its own. Markdown would join the lines of a paragraph,
    unless they end in two spaces.
    """
    lines = text.split("\n")
    for i, line in enumerate(lines):
        if not _is_paragraph(line):
            continue
        cleaned = _strip_hard_break(line)
        if i + 1 < len(lines) and _is_paragraph(lines[i + 1]):
            lines[i] = f"{cleaned.rstrip()}  "
        else:
            lines[i] = cleaned
    return "\n".join(lines)


def _is_paragraph(line: str) -> bool:
    return bool(line.strip()) and not _BLOCK_START.match(line.lstrip())


def _protect_pipes(row: re.Match[str]) -> str:
    """Inside a table, `|` ends the cell even in math, so `$|x|$` has to be spelled out."""
    return _MATH_SPAN.sub(
        lambda span: span[0].replace(r"\|", r"\Vert ").replace("|", r"\vert "), row[0]
    )
