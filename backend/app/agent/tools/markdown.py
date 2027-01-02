import re
from bisect import bisect_left
from collections.abc import Callable

from app.agent.protocol import AnswerStyle
from app.agent.tools.base import ToolInputError

_LOST_COMMANDS = {"\f": r"\f", "\b": r"\b", "\v": r"\v"}
_LOST_TAB = re.compile(r"\t(?=[a-z])")
_LOST_RETURN = re.compile(r"\r(?=[a-z])")
_LOST_NEWLINE_LONG = re.compile(
    r"(?<!\\)(?<!\$\$)(?<!\n)\n(?=(?:abla|atural|cong|eg|eq|ewline|geq|gtr|Leftarrow|leftarrow"
    r"|Leftrightarrow|leftrightarrow|leq|less|mid|ormalsize|otin|ot|parallel|Rightarrow|rightarrow"
    r"|sim|subseteq|supseteq|vdash|vDash)(?![A-Za-z]))"
)
_ALL_MATH = re.compile(r"\$\$.*?\$\$|(?<!\\)\$[^$]+\$", re.DOTALL)

_DISPLAY_MATH = re.compile(r"(?<!\\)\\\[((?:(?!(?<!\\)\\\[).)+?)\\\]", re.DOTALL)
_INLINE_MATH = re.compile(r"(?<!\\)\\\(((?:(?!(?<!\\)\\\().)+?)\\\)", re.DOTALL)

_BACKTICK_RUN = re.compile(r"`+")
_MATH_ONLY = re.compile(r"\$\$.*?\$\$|(?<!\\)\$[^$\n]+\$", re.DOTALL)
_PARAGRAPH_BREAK = re.compile(r"(\n\n+)")
_LEADING_MARKER = re.compile(
    r"^([ \t]*(?:(?:>[ \t]*)+(?:[-*+][ \t]+(?:\[[ xX]\][ \t]+)?)?|[-*+][ \t]+(?:\[[ xX]\][ \t]+)?))"
)
_URL_SPAN = re.compile(r"https?://[^\s<>\"'`)]+")
_HTML_COLOR = re.compile(
    r"\\textcolor\s*\[html\]\s*\{#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})\}", re.IGNORECASE
)
_STRAY_COLOR_SPACE = re.compile(r"(\\textcolor\{[^{}]+\}\{[^{}]+\})\\(?=[ \t])")
_DOLLAR = re.compile(r"(?<!\\)\$")
_DISPLAY_DOLLARS = re.compile(r"(?<!\\)\$\$")
_PRICE = re.compile(r"\d[\d.,]*(?:\s+[^\W\d_]{2,}[^\\=^_]*)?$")
_LINE_START = re.compile(r"\s*(?:[-*+] |\d+[.)] )?")
_TABLE_ROW = re.compile(r"^[ ]*\|.*\|[ ]*$", re.MULTILINE)
_TABLE_DELIM_CELL = re.compile(r"^:?-+:?$")
_MATH_SPAN = re.compile(r"(?<!\\)\$[^$\n]+\$")
_BLOCK_START = re.compile(r"#|>|[-*+] |\d+[.)] |\$\$|```")

_FENCE_LINE = re.compile(r"^[ \t]{0,3}(`{3,}|~{3,})")
_INDENTED_CODE = re.compile(r"^(?:[ ]{4}|\t)")
_STANDALONE_DOLLARS = re.compile(r"^([ \t]*)\$\$[ \t]*$")
_OPEN_DISPLAY = re.compile(r"^(?P<prefix>[ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+)?)\$\$(?P<rest>.+)$")
_CLOSE_DISPLAY = re.compile(r"^(?P<body>.*?)(?<!\\)\$\$(?P<punct>[.,;]?)[ \t]*$")
_CODE_HEADER = re.compile(
    r"(?m)^(?:(?:async\s+)?(?:def|for|with)\s+\S.*|(?:class|while|if|elif|match|case)\s+\S.*|try|else|finally|except(?:\s+\S.*)?):\s*$"
)
_CODE_SYNTAX_TOKENS = ("def ", "function ", "return ", "{", ";", ":=", "=>")

_MATH_ENV_NAMES = (
    "matrix",
    "pmatrix",
    "bmatrix",
    "vmatrix",
    "Bmatrix",
    "Vmatrix",
    "smallmatrix",
    "align",
    "aligned",
    "cases",
    "dcases",
    "array",
    "gather",
    "gathered",
    "split",
)
_MATH_ENV_PATTERN = re.compile(
    r"\\begin\{(?P<env>(?:" + "|".join(_MATH_ENV_NAMES) + r")\*?)\}(?P<body>.*?)\\end\{(?P=env)\}",
    re.DOTALL,
)
_EOL_SINGLE_SLASH = re.compile(r"(?<!\\)\\(?=[ \t]*(?:\n|$))")
_INLINE_SINGLE_SLASH = re.compile(r"(?<!\\)\\(?=[ \t]+\S)")

_MATH_COMMANDS = frozenset(
    {
        "checkmark",
        "times",
        "neq",
        "ne",
        "implies",
        "iff",
        "impliedby",
        "leq",
        "le",
        "geq",
        "ge",
        "pm",
        "mp",
        "cdot",
        "cdots",
        "ldots",
        "dots",
        "approx",
        "equiv",
        "sim",
        "simeq",
        "cong",
        "propto",
        "to",
        "rightarrow",
        "Rightarrow",
        "leftarrow",
        "Leftarrow",
        "leftrightarrow",
        "Leftrightarrow",
        "mapsto",
        "xrightarrow",
        "in",
        "notin",
        "subset",
        "subseteq",
        "supset",
        "supseteq",
        "cup",
        "cap",
        "emptyset",
        "varnothing",
        "forall",
        "exists",
        "neg",
        "land",
        "lor",
        "infty",
        "partial",
        "nabla",
        "circ",
        "bullet",
        "star",
        "oplus",
        "otimes",
        "perp",
        "parallel",
        "angle",
        "triangle",
        "quad",
        "qquad",
        "alpha",
        "beta",
        "gamma",
        "delta",
        "epsilon",
        "varepsilon",
        "zeta",
        "eta",
        "theta",
        "vartheta",
        "iota",
        "kappa",
        "lambda",
        "mu",
        "nu",
        "xi",
        "pi",
        "varpi",
        "rho",
        "varrho",
        "sigma",
        "varsigma",
        "tau",
        "upsilon",
        "phi",
        "varphi",
        "chi",
        "psi",
        "omega",
        "Gamma",
        "Delta",
        "Theta",
        "Lambda",
        "Xi",
        "Pi",
        "Sigma",
        "Upsilon",
        "Phi",
        "Psi",
        "Omega",
        "frac",
        "dfrac",
        "tfrac",
        "sqrt",
        "underline",
        "overline",
        "bar",
        "hat",
        "tilde",
        "vec",
        "dot",
        "ddot",
        "mathbb",
        "mathbf",
        "mathcal",
        "mathrm",
        "mathsf",
        "mathtt",
        "operatorname",
        "ker",
        "dim",
        "det",
        "rank",
        "span",
        "tr",
        "im",
        "Re",
        "Im",
        "sin",
        "cos",
        "tan",
        "cot",
        "sec",
        "csc",
        "arcsin",
        "arccos",
        "arctan",
        "sinh",
        "cosh",
        "tanh",
        "log",
        "ln",
        "exp",
        "lim",
        "sup",
        "inf",
        "max",
        "min",
        "arg",
        "deg",
        "gcd",
        "lcm",
        "mod",
        "pmod",
        "sum",
        "prod",
        "int",
        "iint",
        "iiint",
        "oint",
        "binom",
        "choose",
        "left",
        "right",
        "big",
        "Big",
        "bigg",
        "Bigg",
    }
)
_TEXT_COMMANDS = frozenset({"text", "textbf", "textit", "textrm"})
_TWO_ARG_COMMANDS = frozenset({"frac", "dfrac", "tfrac", "binom"})
_ONE_ARG_COMMANDS = frozenset(
    {
        "sqrt",
        "underline",
        "overline",
        "bar",
        "hat",
        "tilde",
        "vec",
        "dot",
        "ddot",
        "mathbb",
        "mathbf",
        "mathcal",
        "mathrm",
        "mathsf",
        "mathtt",
        "operatorname",
        "xrightarrow",
        "pmod",
        "text",
        "textbf",
        "textit",
        "textrm",
    }
)
_MATH_OP_WORDS = frozenset(
    {
        "det",
        "ker",
        "dim",
        "rank",
        "span",
        "tr",
        "im",
        "sin",
        "cos",
        "tan",
        "ln",
        "log",
        "exp",
        "mod",
    }
)
_COMMAND_NAME = re.compile(r"\\([A-Za-z]+)")
_SUBSCRIPT_VAR = re.compile(
    r"(?<![A-Za-z0-9_\\])[A-Za-z]_(?:\d+|[A-Za-z]|\{[^{}]+\})(?![A-Za-z0-9_])"
)
_BRACED_SUBSCRIPT_VAR = re.compile(r"(?<![A-Za-z0-9_\\])[A-Za-z]_\{[^{}]+\}")
_SHORT_MATH_EXPR = re.compile(r"[=<>+\-*/^_\\()]")
_BARE_DOUBLE_SLASH = re.compile(r"(?<!\\)\\\\(?=[ \t])")
_PROSE_WORD = re.compile(r"^[A-Za-z]{3,}$")


def clean_markdown(source: str, style: AnswerStyle = "typed") -> str:
    text = source.replace("\r\n", "\n")
    for control_character, command in _LOST_COMMANDS.items():
        text = text.replace(control_character, command)
    text = _map_outside_fences(
        text, lambda part: _map_outside_inline_code(part, _restore_lost_tabs_and_returns)
    )
    text = _map_outside_fences(
        text, lambda part: _DISPLAY_MATH.sub(lambda match: f"$${match[1]}$$", part)
    )
    text = _map_outside_fences(
        text, lambda part: _INLINE_MATH.sub(lambda match: f"${match[1].strip()}$", part)
    )
    text = _map_outside_fences(
        text, lambda part: _map_outside_inline_code(part, _restore_lost_newline_commands)
    )
    text = _map_outside_fences(
        text, lambda part: _map_outside_inline_code(part, _normalize_html_color)
    )
    text = _map_outside_fences(
        text, lambda part: _map_outside_code_and_math(part, _heal_bare_latex)
    )
    text = _map_outside_fences(
        text, lambda part: _map_outside_inline_code(part, _repair_matrix_row_breaks)
    )
    text = _map_outside_fences(text, _own_line_display_math)
    text = _map_outside_fences(
        text, lambda part: _map_outside_code_and_math(part, _strip_color_space_escape)
    )
    text = _TABLE_ROW.sub(_protect_pipes, text).strip()

    if not text:
        raise ToolInputError("`markdown` is empty.")
    if _has_open_math(text):
        text = _map_outside_fences(text, lambda part: _map_outside_inline_code(part, _close_math))
    if style == "handwriting":
        text = _map_outside_fences(text, _fence_programs)
        text = _map_outside_fences(text, _keep_line_breaks)
    return text


def _restore_lost_tabs_and_returns(text: str) -> str:
    text = _LOST_TAB.sub(lambda _: r"\t", text)
    return _LOST_RETURN.sub(lambda _: r"\r", text)


def _restore_lost_newline_commands(text: str) -> str:
    return _ALL_MATH.sub(lambda match: _LOST_NEWLINE_LONG.sub(r"\\n", match[0]), text)


def _repair_matrix_row_breaks(text: str) -> str:
    def fix_env(match: re.Match[str]) -> str:
        env = match.group("env")
        body = match.group("body")
        has_row_break = r"\\" in body
        body = _EOL_SINGLE_SLASH.sub(r"\\\\", body)
        if not has_row_break:
            body = _INLINE_SINGLE_SLASH.sub(r"\\\\", body)
        return f"\\begin{{{env}}}{body}\\end{{{env}}}"

    return _MATH_ENV_PATTERN.sub(fix_env, text)


def _heal_bare_latex(text: str) -> str:
    if "\\" not in text and "_" not in text:
        return text
    text = _wrap_bare_math_envs(text)
    return _map_outside(_ALL_MATH, text, _heal_textcolor_and_inline_math)


def _wrap_bare_math_envs(text: str) -> str:
    out: list[str] = []
    cursor = 0
    for match in _MATH_ENV_PATTERN.finditer(text):
        start, end = match.start(), match.end()
        if start > 0 and text[start - 1] == "$":
            continue
        out.append(text[cursor:start])
        block = match.group(0)
        if "\n" in block:
            out.append(f"\n$$\n{block}\n$$\n")
        else:
            out.append(f"$${block}$$")
        cursor = end
    if cursor == 0:
        return text
    out.append(text[cursor:])
    return "".join(out)


def _find_matching_brace(text: str, open_index: int) -> int:
    if open_index >= len(text) or text[open_index] != "{":
        return -1
    depth = 0
    index = open_index
    length = len(text)
    while index < length:
        char = text[index]
        if char == "\\" and index + 1 < length:
            index += 2
            continue
        if char == "{":
            depth += 1
        elif char == "}":
            depth -= 1
            if depth == 0:
                return index
        index += 1
    return -1


def _has_math_command(text: str) -> bool:
    return any(match.group(1) in _MATH_COMMANDS for match in _COMMAND_NAME.finditer(text))


def _has_bare_subscript_equation(text: str) -> bool:
    if _BRACED_SUBSCRIPT_VAR.search(text):
        return True
    return len(_SUBSCRIPT_VAR.findall(text)) >= 2


def _heal_textcolor_and_inline_math(text: str) -> str:
    out: list[str] = []
    cursor = 0
    index = 0
    length = len(text)
    marker = r"\textcolor"
    matched = _match_groups(text)
    while index < length:
        pos = text.find(marker, index)
        if pos == -1:
            break
        after_cmd = pos + len(marker)
        while after_cmd < length and text[after_cmd] in " \t":
            after_cmd += 1
        color_end = (
            matched.get(after_cmd, -1) if after_cmd < length and text[after_cmd] == "{" else -1
        )
        if color_end == -1:
            index = after_cmd
            continue
        body_start = color_end + 1
        while body_start < length and text[body_start] in " \t":
            body_start += 1
        body_end = (
            matched.get(body_start, -1) if body_start < length and text[body_start] == "{" else -1
        )
        if body_end == -1:
            index = color_end + 1
            continue
        out.append(_heal_plain_segment(text[cursor:pos]))
        color = text[after_cmd + 1 : color_end]
        body = text[body_start + 1 : body_end]
        healed_body = _heal_textcolor_body(body)
        out.append(f"\\textcolor{{{color}}}{{{healed_body}}}")
        cursor = body_end + 1
        index = cursor
    out.append(_heal_plain_segment(text[cursor:]))
    return "".join(out)


def _heal_textcolor_body(body: str) -> str:
    if "$" in body:
        return body
    stripped = body.strip()
    if not stripped:
        return body
    if stripped.startswith(r"\text{"):
        text_end = _find_matching_brace(stripped, 5)
        if text_end != -1:
            inner = stripped[6:text_end]
            rest = stripped[text_end + 1 :]
            if not rest.strip():
                if not _has_math_command(inner) and not _has_bare_subscript_equation(inner):
                    return inner
                return f"${stripped}$"
            rest_clean = rest.strip()
            has_gap = inner.endswith((" ", "\t")) or rest.startswith((" ", "\t"))
            is_operator = inner.strip().lower() in _MATH_OP_WORDS
            if has_gap and not is_operator and _SHORT_MATH_EXPR.search(rest_clean):
                return f"{inner.rstrip()} ${rest_clean}$"
            return f"${stripped}$"
    if _has_math_command(stripped) or _has_bare_subscript_equation(stripped):
        return _heal_plain_line(body)
    return body


def _heal_plain_segment(text: str) -> str:
    if "\\" not in text and "_" not in text:
        return text
    lines = text.split("\n")
    healed: list[str] = []
    for line in lines:
        if _FENCE_LINE.match(line) or is_table_delimiter(line):
            healed.append(line)
            continue
        if "|" in line and _TABLE_ROW.match(line):
            healed.append(_heal_table_row(line))
            continue
        healed.append(_heal_plain_line(line))
    return "\n".join(healed)


def _heal_table_row(line: str) -> str:
    parts = re.split(r"((?<!\\)\|)", line)
    return "".join(part if part == "|" else _heal_plain_line(part) for part in parts)


def _heal_plain_line(line: str) -> str:
    prefix = ""
    if marker := _LEADING_MARKER.match(line):
        prefix = marker.group(1)
        line = line[len(prefix) :]
    if len(_DOLLAR.findall(line)) % 2 == 1:
        return f"{prefix}{line}"
    if not (_has_math_command(line) or _has_bare_subscript_equation(line) or r"\text{" in line):
        return f"{prefix}{line}"
    if _BARE_DOUBLE_SLASH.search(line):
        clauses = _BARE_DOUBLE_SLASH.split(line)
        if len(clauses) > 1 and any(
            _has_math_command(c) or _has_bare_subscript_equation(c) for c in clauses
        ):
            healed = "\n".join(
                _heal_single_clause(clause.strip()) for clause in clauses if clause.strip()
            )
            return f"{prefix}{healed}"
    return f"{prefix}{_heal_single_clause(line)}"


def _heal_single_clause(line: str) -> str:
    if not (_has_math_command(line) or _has_bare_subscript_equation(line) or r"\text{" in line):
        return line
    tokens = _tokenize_line(line)
    if not tokens:
        return line
    has_trigger = any(tok[0] in ("math_cmd", "sub_var") for tok in tokens)
    if not has_trigger:
        return _unwrap_standalone_text_commands(line)
    sub_count = sum(1 for tok in tokens if tok[0] == "sub_var")
    has_math_cmd = any(tok[0] == "math_cmd" for tok in tokens)
    has_braced_sub = any(tok[0] == "sub_var" and "{" in tok[1] for tok in tokens)
    if not has_math_cmd and not has_braced_sub and sub_count < 2:
        return line

    kind_flags = [_token_role(tok) for tok in tokens]
    spans: list[tuple[int, int]] = []
    i = 0
    n = len(tokens)
    while i < n:
        if kind_flags[i] == "trigger":
            start = i
            end = i
            while start > 0 and _can_attach_left(tokens, kind_flags, start - 1):
                start -= 1
            while end + 1 < n and _can_attach_right(tokens, kind_flags, end + 1):
                end += 1
            if spans and start <= spans[-1][1] + 1:
                prev_start, _ = spans[-1]
                spans[-1] = (prev_start, end)
            else:
                spans.append((start, end))
            i = end + 1
        else:
            i += 1

    if not spans:
        return line

    merged: list[tuple[int, int]] = []
    for start, end in spans:
        while start <= end and tokens[start][0] == "space":
            start += 1
        while end >= start and tokens[end][0] == "space":
            end -= 1
        while end > start and tokens[end][0] == "punct" and tokens[end][1] in ".,;:!?":
            end -= 1
        if start <= end:
            if merged and _only_math_connectors(tokens[merged[-1][1] + 1 : start]):
                merged[-1] = (merged[-1][0], end)
            else:
                merged.append((start, end))

    out: list[str] = []
    pos = 0
    for start, end in merged:
        if pos < start:
            out.append("".join(tok[1] for tok in tokens[pos:start]))
        chunk = "".join(tok[1] for tok in tokens[start : end + 1]).strip()
        out.append(f"${chunk}$")
        pos = end + 1
    if pos < n:
        out.append("".join(tok[1] for tok in tokens[pos:]))
    return "".join(out)


def _unwrap_standalone_text_commands(line: str) -> str:
    out: list[str] = []
    cursor = 0
    index = 0
    while index < len(line):
        pos = line.find(r"\text{", index)
        if pos == -1:
            break
        end = _find_matching_brace(line, pos + 5)
        if end == -1:
            break
        out.append(line[cursor:pos])
        out.append(line[pos + 6 : end])
        cursor = end + 1
        index = cursor
    if cursor == 0:
        return line
    out.append(line[cursor:])
    return "".join(out)


def _tokenize_line(line: str) -> list[tuple[str, str]]:
    tokens: list[tuple[str, str]] = []
    matched = _match_groups(line)
    i = 0
    n = len(line)
    while i < n:
        ch = line[i]
        if ch in " \t":
            j = i + 1
            while j < n and line[j] in " \t":
                j += 1
            tokens.append(("space", line[i:j]))
            i = j
            continue
        if ch == "\\" and i + 1 < n:
            if line[i + 1] in "{}|[]() ,;!":
                tokens.append(("math_sym", line[i : i + 2]))
                i += 2
                continue
            cmd_match = _COMMAND_NAME.match(line, i)
            if cmd_match:
                name = cmd_match.group(1)
                j = cmd_match.end()
                if name == "sqrt" and j < n and line[j] == "[":
                    close_b = line.find("]", j)
                    if close_b != -1:
                        j = close_b + 1
                args_needed = (
                    2 if name in _TWO_ARG_COMMANDS else (1 if name in _ONE_ARG_COMMANDS else 0)
                )
                for _ in range(args_needed):
                    while j < n and line[j] in " \t":
                        j += 1
                    brace_end = matched.get(j, -1) if j < n and line[j] == "{" else -1
                    if brace_end == -1:
                        break
                    j = brace_end + 1
                kind = (
                    "text_cmd"
                    if name in _TEXT_COMMANDS
                    else ("math_cmd" if name in _MATH_COMMANDS else "other_cmd")
                )
                tokens.append((kind, line[i:j]))
                i = j
                continue
            tokens.append(("punct", line[i : i + 2]))
            i += 2
            continue
        if ch in "({[":
            end_idx = matched.get(i, -1)
            if end_idx != -1:
                tokens.append(("group", line[i : end_idx + 1]))
                i = end_idx + 1
                continue
        if line.startswith(("http://", "https://"), i):
            url_match = _URL_SPAN.match(line, i)
            if url_match:
                tokens.append(("prose", url_match.group(0)))
                i = url_match.end()
                continue
        sub_match = _SUBSCRIPT_VAR.match(line, i)
        if sub_match:
            tokens.append(("sub_var", sub_match.group(0)))
            i = sub_match.end()
            continue
        if ch.isalpha():
            j = i + 1
            while j < n and (line[j].isalnum() or line[j] == "_"):
                j += 1
            word = line[i:j]
            while j < n and line[j] in "^_":
                if j + 1 < n and line[j + 1] == "{":
                    b_end = matched.get(j + 1, -1)
                    if b_end == -1:
                        break
                    j = b_end + 1
                elif j + 1 < n and (line[j + 1].isalnum() or line[j + 1] in "+-"):
                    j += 2
                else:
                    break
            raw = line[i:j]
            if len(raw) > len(word):
                tokens.append(("sub_var", raw))
            elif word.lower() in _MATH_OP_WORDS or len(word) <= 2:
                tokens.append(("short_ident", word))
            else:
                tokens.append(("word", word))
            i = j
            continue
        if ch.isdigit():
            j = i + 1
            while j < n and (
                line[j].isdigit() or (line[j] == "." and j + 1 < n and line[j + 1].isdigit())
            ):
                j += 1
            if j < n and line[j].isalpha() and (j + 1 == n or not line[j + 1].isalpha()):
                j += 1
            tokens.append(("number", line[i:j]))
            i = j
            continue
        if ch in "=+-*/^<>|":
            tokens.append(("op", ch))
            i += 1
            continue
        tokens.append(("punct", ch))
        i += 1
    return tokens


def _match_groups(text: str) -> dict[int, int]:
    pairs = {"(": ")", "{": "}", "[": "]"}
    stacks: dict[str, list[int]] = {"(": [], "{": [], "[": []}
    close_to_open = {")": "(", "}": "{", "]": "["}
    matched: dict[int, int] = {}
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        if ch == "\\" and i + 1 < n:
            i += 2
            continue
        if ch in pairs:
            stacks[ch].append(i)
        elif ch in close_to_open:
            opener = close_to_open[ch]
            if stacks[opener]:
                matched[stacks[opener].pop()] = i
        i += 1
    return matched


def _token_role(tok: tuple[str, str]) -> str:
    kind, _ = tok
    if kind in ("math_cmd", "sub_var"):
        return "trigger"
    if kind in ("text_cmd", "math_sym", "op", "number", "short_ident", "group"):
        return "math"
    if kind == "space":
        return "space"
    return "prose"


_PROSE_SHORT_WORDS = frozenset(
    {
        "is",
        "in",
        "to",
        "of",
        "at",
        "by",
        "on",
        "or",
        "if",
        "so",
        "as",
        "be",
        "we",
        "an",
        "do",
        "no",
        "it",
    }
)


def _can_attach_left(tokens: list[tuple[str, str]], roles: list[str], idx: int) -> bool:
    while idx >= 0:
        kind, val = tokens[idx]
        role = roles[idx]
        if role in ("trigger", "math"):
            if kind == "short_ident" and val.lower() in _PROSE_SHORT_WORDS:
                return False
            if kind == "group":
                return _looks_like_math_group(val)
            return True
        if kind == "space" or (kind == "punct" and val == ","):
            idx -= 1
            continue
        return False
    return False


def _can_attach_right(tokens: list[tuple[str, str]], roles: list[str], idx: int) -> bool:
    n = len(tokens)
    while idx < n:
        kind, val = tokens[idx]
        role = roles[idx]
        if role in ("trigger", "math"):
            if kind == "short_ident" and val.lower() in _PROSE_SHORT_WORDS:
                return False
            if kind == "group":
                return _looks_like_math_group(val)
            return True
        if kind == "space" or (kind == "punct" and val == ","):
            idx += 1
            continue
        return False
    return False


def _looks_like_math_group(val: str) -> bool:
    inner = val[1:-1].strip()
    if not inner or _PROSE_WORD.match(inner):
        return False
    words = [
        w
        for w in re.findall(r"[A-Za-z]+", inner)
        if len(w) >= 3 and w.lower() not in _MATH_OP_WORDS
    ]
    return not (len(words) >= 2 and not _SHORT_MATH_EXPR.search(inner))


def _only_math_connectors(tokens: list[tuple[str, str]]) -> bool:
    if not tokens:
        return True
    return all(
        kind in ("space", "op", "math_sym") or (kind == "punct" and val == ",")
        for kind, val in tokens
    )


def _own_line_display_math(text: str) -> str:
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
    plain: list[str] = []

    def collect(part: str) -> str:
        def record(segment: str) -> str:
            plain.append(segment)
            return segment

        _map_outside_inline_code(part, record)
        return part

    _map_outside_fences(text, collect)
    plain_text = "".join(plain)
    is_open = [len(marks.findall(plain_text)) % 2 for marks in (_DOLLAR, _DISPLAY_DOLLARS)]
    return any(is_open)


def _close_math(text: str) -> str:
    parts = _DISPLAY_DOLLARS.split(text)
    if len(parts) % 2 == 0:
        formula, blank_line, rest = parts[-1].partition("\n\n")
        parts[-1:] = [f"{formula.rstrip()}\n", f"{blank_line}{rest}"]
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
    start = _LINE_START.match(line)
    position = start.end() if start else 0
    return f"{line[:position]}${line[position:]}"


def _map_outside_fences(text: str, transform: Callable[[str], str]) -> str:
    lines = text.splitlines(keepends=True)
    if not lines:
        return text
    parts: list[str] = []
    chunk: list[str] = []
    fence_char: str | None = None
    fence_len = 0
    for line in lines:
        if fence_char is None:
            match = _FENCE_LINE.match(line)
            if match:
                if chunk:
                    parts.append(transform("".join(chunk)))
                    chunk = []
                fence_char = match.group(1)[0]
                fence_len = len(match.group(1))
                parts.append(line)
            else:
                chunk.append(line)
        else:
            parts.append(line)
            match = _FENCE_LINE.match(line)
            if (
                match
                and match.group(1)[0] == fence_char
                and len(match.group(1)) >= fence_len
                and line[match.end() :].strip() == ""
            ):
                fence_char = None
                fence_len = 0
    if chunk:
        parts.append(transform("".join(chunk)))
    return "".join(parts)


def _map_outside_inline_code(text: str, transform: Callable[[str], str]) -> str:
    if "`" not in text:
        return transform(text)
    spans = _inline_code_spans(text)
    if not spans:
        return transform(text)
    parts: list[str] = []
    cursor = 0
    for start, end in spans:
        if start > cursor:
            parts.append(transform(text[cursor:start]))
        parts.append(text[start:end])
        cursor = end
    if cursor < len(text):
        parts.append(transform(text[cursor:]))
    return "".join(parts)


def _inline_code_spans(text: str) -> list[tuple[int, int]]:
    spans: list[tuple[int, int]] = []
    offset = 0
    for index, segment in enumerate(_PARAGRAPH_BREAK.split(text)):
        if index % 2 == 0 and "`" in segment:
            runs = [
                (m.start(), m.end(), m.end() - m.start()) for m in _BACKTICK_RUN.finditer(segment)
            ]
            starts_by_len: dict[int, list[int]] = {}
            ends_by_len: dict[int, list[int]] = {}
            for s, e, run_len in runs:
                starts_by_len.setdefault(run_len, []).append(s)
                ends_by_len.setdefault(run_len, []).append(e)
            cursor = 0
            for s, e, run_len in runs:
                if s < cursor:
                    continue
                starts = starts_by_len[run_len]
                pos = bisect_left(starts, e)
                if pos < len(starts):
                    next_e = ends_by_len[run_len][pos]
                    spans.append((offset + s, offset + next_e))
                    cursor = next_e
        offset += len(segment)
    return spans


def _map_outside_code_and_math(text: str, transform: Callable[[str], str]) -> str:
    return _map_outside_inline_code(text, lambda part: _map_outside(_MATH_ONLY, part, transform))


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
    paragraphs = text.split("\n\n")
    return "\n\n".join(f"```\n{p}\n```" if _is_program(p) else p for p in paragraphs)


def _is_program(paragraph: str) -> bool:
    lines = paragraph.split("\n")
    is_indented = any(line.startswith("  ") for line in lines[1:])
    has_code_syntax = any(token in paragraph for token in _CODE_SYNTAX_TOKENS) or bool(
        _CODE_HEADER.search(paragraph)
    )
    return (
        is_indented
        and has_code_syntax
        and "$" not in paragraph
        and not _gfm_table_lines(lines)
        and all(map(_is_paragraph, lines))
    )


def _keep_line_breaks(text: str) -> str:
    lines = text.split("\n")
    table_lines = _gfm_table_lines(lines)

    def is_para(index: int) -> bool:
        return index not in table_lines and _is_paragraph(lines[index])

    for i, line in enumerate(lines):
        if not is_para(i):
            continue
        cleaned = _strip_hard_break(line)
        if i + 1 < len(lines) and is_para(i + 1):
            lines[i] = f"{cleaned.rstrip()}  "
        else:
            lines[i] = cleaned
    return "\n".join(lines)


def _is_paragraph(line: str) -> bool:
    return bool(line.strip()) and not _BLOCK_START.match(line.lstrip())


def split_table_cells(line: str) -> list[str]:
    stripped = line.strip()
    if stripped.startswith("|"):
        stripped = stripped[1:]
    if stripped.endswith("|") and not stripped.endswith(r"\|"):
        stripped = stripped[:-1]
    return [cell.strip() for cell in re.split(r"(?<!\\)\|", stripped)]


def is_table_delimiter(line: str) -> bool:
    stripped = line.strip()
    if "|" not in stripped:
        return False
    cells = split_table_cells(stripped)
    return bool(cells) and all(_TABLE_DELIM_CELL.match(cell) for cell in cells)


def _gfm_table_lines(lines: list[str]) -> set[int]:
    table_indices: set[int] = set()
    i = 0
    while i + 1 < len(lines):
        header = lines[i]
        delim = lines[i + 1]
        if (
            _is_paragraph(header)
            and "|" in header
            and is_table_delimiter(delim)
            and len(split_table_cells(header)) == len(split_table_cells(delim))
        ):
            table_indices.add(i)
            table_indices.add(i + 1)
            i += 2
            while i < len(lines) and _is_paragraph(lines[i]) and "|" in lines[i]:
                table_indices.add(i)
                i += 1
            continue
        i += 1
    return table_indices


def _protect_pipes(row: re.Match[str]) -> str:
    return _MATH_SPAN.sub(
        lambda span: span[0].replace(r"\|", r"\Vert ").replace("|", r"\vert "), row[0]
    )
