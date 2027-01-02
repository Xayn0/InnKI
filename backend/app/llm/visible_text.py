OPEN, CLOSE = "<think>", "</think>"


class VisibleText:
    def __init__(self, *, json_mode: bool = False) -> None:
        self._buf = ""
        self._in_think = False
        self._has_emitted = False
        self._json_mode = json_mode
        self._json_depth = 0
        self._in_json_string = False
        self._json_escaped = False

    def add(self, text: str) -> str:
        if not text:
            return ""
        self._buf += text
        out: list[str] = []
        while self._buf:
            if self._in_think:
                end = self._buf.find(CLOSE)
                if end != -1:
                    self._buf = self._buf[end + len(CLOSE) :]
                    self._in_think = False
                    continue
                keep = _partial_suffix(self._buf, CLOSE)
                self._buf = self._buf[-keep:] if keep else ""
                break
            if self._json_mode and self._in_json_string:
                end = self._consume_json_string(out)
                if end:
                    continue
                break
            start = self._buf.find(OPEN)
            if self._json_mode:
                json_pos = self._first_json_boundary(start)
                if json_pos != -1:
                    prefix = self._buf[:json_pos]
                    if prefix and (self._has_emitted or prefix.strip()):
                        out.append(prefix)
                        self._has_emitted = True
                    ch = self._buf[json_pos]
                    out.append(ch)
                    self._has_emitted = True
                    if ch in "{[":
                        self._json_depth += 1
                    elif ch in "}]" and self._json_depth > 0:
                        self._json_depth -= 1
                    elif ch == '"':
                        self._in_json_string = True
                        self._json_escaped = False
                    self._buf = self._buf[json_pos + 1 :]
                    continue
            if start != -1:
                prefix = self._buf[:start]
                if prefix and (self._has_emitted or prefix.strip()):
                    out.append(prefix)
                    self._has_emitted = True
                self._buf = self._buf[start + len(OPEN) :]
                self._in_think = True
                continue
            if not self._has_emitted and not self._buf.strip():
                break
            keep = _partial_suffix(self._buf, OPEN)
            if keep:
                prefix = self._buf[:-keep]
                if prefix:
                    if not self._has_emitted and not prefix.strip():
                        break
                    out.append(prefix)
                    self._has_emitted = True
                    self._buf = self._buf[-keep:]
                break
            out.append(self._buf)
            self._has_emitted = True
            self._buf = ""
            break
        return "".join(out)

    def _first_json_boundary(self, stop: int) -> int:
        limit = len(self._buf) if stop == -1 else stop
        for i in range(limit):
            ch = self._buf[i]
            if ch in "{[":
                return i
            if self._json_depth > 0 and ch in '"}]':
                return i
        return -1

    def _consume_json_string(self, out: list[str]) -> bool:
        buf = self._buf
        for i, ch in enumerate(buf):
            if self._json_escaped:
                self._json_escaped = False
            elif ch == "\\":
                self._json_escaped = True
            elif ch == '"':
                out.append(buf[: i + 1])
                self._has_emitted = True
                self._buf = buf[i + 1 :]
                self._in_json_string = False
                return True
        out.append(buf)
        self._has_emitted = True
        self._buf = ""
        return False

    def finish(self) -> str:
        buf, self._buf = self._buf, ""
        return "" if self._in_think else buf


def _partial_suffix(text: str, tag: str) -> int:
    limit = min(len(text), len(tag) - 1)
    for length in range(limit, 0, -1):
        if text.endswith(tag[:length]):
            return length
    return 0
