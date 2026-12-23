"""What the key check says about a service."""

import pytest

from app.llm.base import LLMError
from scripts.check_keys import check
from tests.fakes import ScriptedProvider, chain_of, turn


@pytest.mark.parametrize(
    ("answer", "verdict"),
    [
        (turn(calls=[("report_color", {"color": "Red"})]), "works, answered in"),
        (turn(calls=[("report_color", {"color": "blue"})]), "did not read the picture"),
        (turn("It is red."), "did not use the tool"),
        ([LLMError("bad_key", 401)], "the key was not accepted (status 401)"),
        ([LLMError("rate_limited", 429)], "busy or over its limit"),
    ],
)
async def test_the_verdict_is_in_plain_words(answer, verdict):
    route = chain_of(ScriptedProvider(answer)).routes[0]

    assert verdict in await check(route)


async def test_an_unexpected_error_is_named_without_its_text():
    class Broken(ScriptedProvider):
        async def stream(self, request):
            raise ValueError("Bearer secret-key")
            yield

    route = chain_of(Broken()).routes[0]

    assert await check(route) == "failed unexpectedly (ValueError)"
