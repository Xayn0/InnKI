"""Rejects request bodies above a size limit, before they are held in memory.

The rest of a rejected body is read and dropped. Answering in the middle of an upload would reset
the connection, and the browser would report a network failure instead of our answer.
"""

from starlette.exceptions import HTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send


class BodySizeLimitMiddleware:
    def __init__(self, app: ASGIApp, max_bytes: int) -> None:
        self._app = app
        self._max_bytes = max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        received = 0

        async def limited_receive() -> Message:
            # Counting beats trusting Content-Length, which chunked requests do not send.
            nonlocal received
            message = await receive()
            received += len(message.get("body", b""))
            if received > self._max_bytes:
                while message.get("more_body"):
                    message = await receive()
                raise HTTPException(413, "The request is too large.")
            return message

        await self._app(scope, limited_receive if scope["type"] == "http" else receive, send)
