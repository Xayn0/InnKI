from collections.abc import Mapping

from starlette.exceptions import HTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

DEFAULT_MAX_BYTES = 16_000


class BodyLimitMiddleware:
    def __init__(self, app: ASGIApp, max_bytes_by_path: Mapping[str, int]) -> None:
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
