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

_CODE_BLOCK = re.compile(r"```.*?```", re.DOTALL)
_CODE = re.compile(r"```.*?```|`[^`\n]*`", re.DOTALL)
_CODE_OR_MATH = re.compile(r"```.*?```|`[^`\n]*`|\$\$.*?\$\$|(?<!\\)\$[^$\n]+\$", re.DOTALL)
_HTML_COLOR = re.compile(
    r"\\textcolor\s*\[html\]\s*\{#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})\}", re.IGNORECASE
)
_STRAY_COLOR_SPACE = re.compile(r"(\\textcolor\{[^{}]+\}\{[^{}]+\})\\(?=[ \t])")
_DOLLAR = re.compile(r"(?<!\\)\$")
_DISPLAY_DOLLARS = re.compile(r"(?<!\\)\$\$")
# A number and then words, without anything that belongs in a formula.
_PRICE = re.compile(r"\d[\d.,]*(?:\s+[^\W\d_]{2,}[^\\=^_]*)?$")
_LINE_START = re.compile(r"\s*(?:[-*+] |\d+[.)] )?")
_TABLE_ROW = re.compile(r"^[ ]*\|.*\|[ ]*$", re.MULTILINE)
_MATH_SPAN = re.compile(r"(?<!\\)\$[^$\n]+\$")
# A line that starts something other than a paragraph.
_BLOCK_START = re.compile(r"\||#|>|[-*+] |\d+[.)] |\$\$|```")

_FENCE_LINE = re.compile(r"^[ \t]{0,3}(`{3,}|~{3,})")
_INDENTED_CODE = re.compile(r"^(?:[ ]{4}|\t)")
_STANDALONE_DOLLARS = re.compile(r"^([ \t]*)\$\$[ \t]*$")
_OPEN_DISPLAY = re.compile(r"^(?P<prefix>[ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+)?)\$\$(?P<rest>.+)$")
_CLOSE_DISPLAY = re.compile(r"^(?P<body>.*?)(?<!\\)\$\$(?P<punct>[.,;]?)[ \t]*$")


def clean_markdown(source: str, style: AnswerStyle = "typed") -> str:
    """Return `source` ready to render. Raise ToolInputError when it cannot be repaired."""
    text = source.replace("\r\n", "\n")
    for control_character, command in _LOST_COMMANDS.items():
        text = text.replace(control_character, command)
    text = _LOST_TAB.sub(lambda _: r"\t", text)
    text = _LOST_RETURN.sub(lambda _: r"\r", text)
    text = _DISPLAY_MATH.sub(lambda match: f"$${match[1]}$$", text)
    text = _INLINE_MATH.sub(lambda match: f"${match[1].strip()}$", text)
    text = _map_outside(_CODE_BLOCK, text, _own_line_display_math)
    text = _map_outside(_CODE, text, _normalize_html_color)
    text = _map_outside(_CODE_OR_MATH, text, _strip_color_space_escape)
    text = _TABLE_ROW.sub(_protect_pipes, text).strip()

    if not text:
        raise ToolInputError("`markdown` is empty.")
    if _has_open_math(text):
        text = _map_outside(_CODE, text, _close_math)
    if style == "handwriting":
        text = _map_outside(_CODE_BLOCK, text, _fence_programs)
        text = _map_outside(_CODE_BLOCK, text, _keep_line_breaks)
    return text


def _own_line_display_math(text: str) -> str:
    """Put opening and closing `$$` of multiline display math on their own lines.

    remark-math drops anything after the opening `$$` as fence metadata and ignores closing `$$`
    unless it sits alone on its line. Runs in a single O(n) pass with anchored line regexes.
    """
    out: list[str] = []
    fence: tuple[str, int] | None = None
    in_math = False
    math_indent = ""

    for line in text.split("\n"):
        if fence is not None:
            out.append(line)
            if (
                (match := _FENCE_LINE.match(line))
                and match[1][0] == fence[0]
                and len(match[1]) >= fence[1]
                and not line[match.end() :].strip()
            ):
                fence = None
            continue

        if not in_math:
            if match := _FENCE_LINE.match(line):
                fence = (match[1][0], len(match[1]))
                out.append(line)
                continue
            stripped = line.lstrip()
            if _INDENTED_CODE.match(line) or stripped.startswith((">", "|")):
                out.append(line)
                continue
            if standalone := _STANDALONE_DOLLARS.match(line):
                in_math = True
                math_indent = standalone[1]
                out.append(line)
                continue
            if opened := _OPEN_DISPLAY.match(line):
                rest = opened.group("rest")
                if rest.strip() and not _DISPLAY_DOLLARS.search(rest):
                    prefix = opened.group("prefix")
                    has_list = prefix.strip() != ""
                    indent = " " * len(prefix) if has_list else prefix
                    out.append(f"{prefix}$$")
                    out.append(f"{indent}{rest.lstrip()}")
                    in_math = True
                    math_indent = indent
                    continue
            out.append(line)
            continue

        if _STANDALONE_DOLLARS.match(line):
            in_math = False
            math_indent = ""
            out.append(line)
            continue
        if (closed := _CLOSE_DISPLAY.match(line)) and closed.group("body").strip():
            body = closed.group("body").rstrip()
            punct = closed.group("punct")
            if math_indent and not body.startswith(math_indent):
                body = f"{math_indent}{body}"
            out.append(f"{body}{punct}")
            out.append(f"{math_indent}$$")
            in_math = False
            math_indent = ""
            continue
        if math_indent and line.strip() and not line.startswith(math_indent):
            out.append(f"{math_indent}{line}")
        else:
            out.append(line)

    return "\n".join(out)


def _has_open_math(text: str) -> bool:
    without_code = _CODE.sub("", text)
    is_open = [len(marks.findall(without_code)) % 2 for marks in (_DOLLAR, _DISPLAY_DOLLARS)]
    return any(is_open)


def _close_math(text: str) -> str:
    """Close a formula where it can only have ended: $$ before the next blank line, $ in its line.

    Refusing the text instead would make the model write all of it again.
    """
    parts = _DISPLAY_DOLLARS.split(text)
    if len(parts) % 2 == 0:
        formula, blank_line, rest = parts[-1].partition("\n\n")
        parts[-1:] = [f"{formula.rstrip()}\n", f"{blank_line}{rest}"]
    # Every other part is a formula between two $$.
    outside = [
        "\n".join(map(_close_in_line, part.split("\n"))) if i % 2 == 0 else part
        for i, part in enumerate(parts)
    ]
    return "$$".join(outside)


def _close_in_line(line: str) -> str:
    dollars = list(_DOLLAR.finditer(line))
    if len(dollars) % 2 == 0:
        return line
    before, after = line[: dollars[-1].start()], line[dollars[-1].end() :]
    if _PRICE.match(after):
        return rf"{before}\${after}"
    if after.strip(" .,;:"):
        return f"{line.rstrip()}$"
    # The last one closes a formula, so the first one is missing.
    start = _LINE_START.match(line)
    position = start.end() if start else 0
    return f"{line[:position]}${line[position:]}"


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


def _fence_programs(text: str) -> str:
    """Plain lines with indented ones among them are a program. Markdown keeps the indentation only
    in a code block, which looks no different when it is written by hand.
    """
    paragraphs = text.split("\n\n")
    return "\n\n".join(f"```\n{p}\n```" if _is_program(p) else p for p in paragraphs)


def _is_program(paragraph: str) -> bool:
    lines = paragraph.split("\n")
    is_indented = any(line.startswith("  ") for line in lines[1:])
    return is_indented and "$" not in paragraph and all(map(_is_paragraph, lines))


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
