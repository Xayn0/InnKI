"""Bounds request bodies, whatever route they are for.

An answer that is ready before the upload is over (too large, over the rate limit, not signed in)
waits until the rest has been read and dropped. Answering in the middle of an upload would reset the
connection, and the browser would report a network failure instead of our answer.
"""

from collections.abc import Mapping

from starlette.exceptions import HTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

# Plenty for everything but a run. JSON can take a hundred times its size once it is parsed.
DEFAULT_MAX_BYTES = 16_000


class BodyLimitMiddleware:
    def __init__(self, app: ASGIApp, max_bytes_by_path: Mapping[str, int]) -> None:
        """Paths that are not listed get DEFAULT_MAX_BYTES."""
        self._app = app
        self._max_bytes_by_path = max_bytes_by_path

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self._app(scope, receive, send)
            return

        max_bytes = self._max_bytes_by_path.get(scope["path"], DEFAULT_MAX_BYTES)
        received = 0
        is_complete = False

        async def limited_receive() -> Message:
            # Counting beats trusting Content-Length, which chunked requests do not send.
            nonlocal received, is_complete
            message = await receive()
            is_complete = not message.get("more_body")
            received += len(message.get("body", b""))
            if received > max_bytes:
                raise HTTPException(413, "The request is too large.")
            return message

        async def send_after_upload(message: Message) -> None:
            nonlocal is_complete
            while not is_complete:
                is_complete = not (await receive()).get("more_body")
            await send(message)

        await self._app(scope, limited_receive, send_after_upload)
