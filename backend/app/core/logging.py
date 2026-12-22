"""Logging setup with one hard rule: no keys, tokens, prompts or snapshots in the logs.

Two things would break that rule by default, so both are closed here rather than at every call:
SDK debug logs print whole request bodies, and exception messages can quote the data that caused
them (a Pydantic error includes the offending input).
"""

import logging
import traceback

LOG_FORMAT = "%(asctime)s %(levelname)s %(name)s %(message)s"

# These log requests (URLs, headers or full bodies) at INFO or DEBUG.
CHATTY_LIBRARIES = ("anthropic", "openai", "httpx", "httpx2", "httpcore", "httpcore2")


class SafeFormatter(logging.Formatter):
    """Prints where an exception happened and its type, but not its message."""

    def formatException(self, ei) -> str:  # type: ignore[no-untyped-def]
        lines: list[str] = []
        error = ei[1]
        while error is not None:
            lines += traceback.format_tb(error.__traceback__)
            lines.append(f"{type(error).__module__}.{type(error).__qualname__}\n")
            error = error.__cause__ or error.__context__
        return "".join(lines).rstrip()


def configure_logging(level: str) -> None:
    handler = logging.StreamHandler()
    handler.setFormatter(SafeFormatter(LOG_FORMAT))
    logging.basicConfig(level=level, handlers=[handler], force=True)

    # Uvicorn installs its own handlers; route its records through ours.
    for name in ("uvicorn", "uvicorn.error", "uvicorn.access"):
        logger = logging.getLogger(name)
        logger.handlers.clear()
        logger.propagate = True
    for name in CHATTY_LIBRARIES:
        logging.getLogger(name).setLevel(logging.WARNING)
