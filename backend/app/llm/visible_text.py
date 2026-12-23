"""Leaves out the thoughts that some open models write into their answer as <think>...</think>."""

OPEN, CLOSE = "<think>", "</think>"


class VisibleText:
    """Filters one streamed answer. Thoughts can only be at its beginning."""

    def __init__(self) -> None:
        # Text that may turn out to be a part of a tag.
        self._held = ""
        self._is_thinking = False
        self._is_past_thoughts = False

    def add(self, text: str) -> str:
        """The part of the answer that can be shown now."""
        if self._is_past_thoughts:
            return text
        self._held += text
        if not self._is_thinking:
            start = self._held.lstrip()
            if len(start) < len(OPEN) and OPEN.startswith(start):
                return ""
            if not start.startswith(OPEN):
                return self.finish()
            self._is_thinking = True
        _, tag, answer = self._held.partition(CLOSE)
        if not tag:
            self._held = self._held[-len(CLOSE) :]
            return ""
        self._is_past_thoughts = True
        return answer

    def finish(self) -> str:
        """What was held back, now that no thoughts can follow. Unfinished ones are dropped."""
        self._is_past_thoughts = True
        held, self._held = self._held, ""
        return "" if self._is_thinking else held
