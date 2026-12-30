OPEN, CLOSE = "<think>", "</think>"


class VisibleText:
    def __init__(self) -> None:
        self._buf = ""
        self._in_think = False
        self._has_emitted = False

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
            start = self._buf.find(OPEN)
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

    def finish(self) -> str:
        buf, self._buf = self._buf, ""
        return "" if self._in_think else buf


def _partial_suffix(text: str, tag: str) -> int:
    limit = min(len(text), len(tag) - 1)
    for length in range(limit, 0, -1):
        if text.endswith(tag[:length]):
            return length
    return 0
