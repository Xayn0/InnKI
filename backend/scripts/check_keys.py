import argparse
import asyncio
import base64
import logging
import struct
import time
import zlib
from contextlib import aclosing

from app.core.config import Settings
from app.core.errors import ModelNotSetUp
from app.llm.accounts import ALL_SERVICES, Account, ServerService
from app.llm.base import FailureReason, LLMError
from app.llm.budget import DailyBudget
from app.llm.catalog import AUTO_MODEL_ID, FREE_MODELS, PAID_MODELS
from app.llm.chain import Route
from app.llm.gateway import ModelGateway
from app.llm.types import (
    ImagePart,
    ModelRequest,
    TextPart,
    ToolSpec,
    TurnFinished,
    UserMessage,
)
from app.main import server_keys

WAIT_S = 25

VARIABLES: dict[Account | ServerService, str] = {
    "anthropic": "ANTHROPIC_API_KEY",
    "openrouter": "OPENROUTER_API_KEY",
    "cloudflare": "CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN",
    "requesty": "REQUESTY_API_KEY",
    "zai": "ZAI_API_KEY",
    "google": "GOOGLE_API_KEY",
}

PROBLEMS: dict[FailureReason, str] = {
    "no_credit": "the account has no credit for it",
    "bad_key": "the key was not accepted",
    "rate_limited": "busy or over its limit just now. The key may well be fine; try again later",
    "unavailable": "could not be reached, or is down",
    "timed_out": f"no answer within {WAIT_S} seconds",
    "rejected": "the request was refused. Check the account ID and whether the model still exists",
}

TOOL = ToolSpec(
    "report_color",
    "Report the color of the picture.",
    {"type": "object", "properties": {"color": {"type": "string"}}, "required": ["color"]},
)


def red_square_png() -> bytes:
    def chunk(kind: bytes, data: bytes) -> bytes:
        checksum = struct.pack(">I", zlib.crc32(kind + data))
        return struct.pack(">I", len(data)) + kind + data + checksum

    size = 64
    header = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)
    rows = (b"\x00" + b"\xff\x00\x00" * size) * size
    body = chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")
    return b"\x89PNG\r\n\x1a\n" + body


QUESTION = UserMessage(
    (
        ImagePart("image/png", base64.b64encode(red_square_png()).decode()),
        TextPart("Which color is this picture? Answer by calling the tool report_color."),
    )
)


async def check(route: Route) -> str:
    spec = route.spec
    request = ModelRequest(
        spec.model, spec.max_tokens, spec.effort, "Be brief.", (QUESTION,), (TOOL,)
    )
    started = time.monotonic()
    try:
        async with asyncio.timeout(WAIT_S), aclosing(route.provider.stream(request)) as events:
            turns = [event async for event in events if isinstance(event, TurnFinished)]
    except TimeoutError:
        return PROBLEMS["timed_out"]
    except LLMError as error:
        status = f" (status {error.status})" if error.status else ""
        return PROBLEMS[error.reason] + status
    except Exception as error:
        return f"failed unexpectedly ({type(error).__name__})"
    calls = turns[0].message.tool_calls
    if not calls:
        return "answers, but did not use the tool, which the assistant needs"
    if "red" not in calls[0].arguments_json.lower():
        return "answers, but did not read the picture"
    return f"works, answered in {time.monotonic() - started:.1f} s"


def routes_on(gateway: ModelGateway) -> list[Route]:
    routes = list(gateway.open_chain(AUTO_MODEL_ID, {}).routes)
    for model in (*PAID_MODELS, *FREE_MODELS):
        try:
            routes += gateway.open_chain(model.id, {}).routes
        except ModelNotSetUp:
            continue
    return list({(route.spec.endpoint, route.spec.model): route for route in routes}.values())


async def main() -> None:
    parser = argparse.ArgumentParser(description="Check the AI keys of this server.")
    parser.add_argument("--free", action="store_true", help="leave out the models that cost money")
    free_only = parser.parse_args().free
    logging.disable(logging.INFO)

    settings = Settings()
    keys = server_keys(settings)
    gateway = ModelGateway(keys, DailyBudget(settings.daily_budget_usd))
    try:
        for route in routes_on(gateway):
            if not (free_only and route.model.price):
                name = ALL_SERVICES[route.spec.account].label
                print(f"{name:11} {route.spec.model:40} {await check(route)}", flush=True)
    finally:
        await gateway.aclose()
    for account, variables in VARIABLES.items():
        if account not in keys:
            print(f"{ALL_SERVICES[account].label:11} not set up: put {variables} in backend/.env")


if __name__ == "__main__":
    asyncio.run(main())
