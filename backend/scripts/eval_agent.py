"""Runs the real agent on drawn scenarios and scores what it does.

    python -m scripts.eval_agent                         # everything, model "auto"
    python -m scripts.eval_agent --model free --only plot,subsets
    python -m scripts.eval_agent --server http://localhost:8001
    python -m scripts.eval_agent --draw-only --out sheets

Uses the AI keys in backend/.env, so it costs money or free quota: a scenario takes one to three
model calls. They count as the caller's own keys, so every model can be chosen and the daily budget
does not apply. With --server, the runs go to a running API instead, as those of a guest, with its
choice of models, its rate limit and its budget. With --out, the sheets and full transcripts are
saved for reading.
"""

import argparse
import asyncio
import json
import time
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
from pydantic import TypeAdapter

from app.agent.protocol import (
    PROTOCOL_VERSION,
    Activity,
    AgentEvent,
    AgentRunRequest,
    MessageDelta,
    NotesRequested,
    ProposalEvent,
    RunCompleted,
    RunFailed,
    RunStarted,
)
from app.core.config import Settings
from app.core.logging import configure_logging
from app.main import build_services, server_keys
from scripts.eval_scenarios import SCENARIOS, Result, Scenario
from scripts.eval_sheet import Sheet

Agent = Callable[[AgentRunRequest], AsyncIterator[AgentEvent]]

EVENT = TypeAdapter(AgentEvent)


async def main() -> None:
    options = _parse_arguments()
    names = options.only.split(",") if options.only else [s.name for s in SCENARIOS]
    scenarios = [scenario for scenario in SCENARIOS if scenario.name in names]
    if options.out:
        options.out.mkdir(parents=True, exist_ok=True)
    if options.draw_only:
        for scenario in scenarios:
            sheet = Sheet()
            scenario.draw(sheet)
            _save_images(sheet, options.out, scenario.name)
        return

    configure_logging("WARNING")
    passed = total = 0
    async with _agent_on(options.server) if options.server else _agent_in_process() as agent:
        for i, scenario in enumerate(scenarios):
            if i:
                await asyncio.sleep(options.pause)
            scenario_passed, scenario_total = await _evaluate(scenario, agent, options)
            passed, total = passed + scenario_passed, total + scenario_total
    print(f"\n{passed} of {total} checks passed")


def _parse_arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--model", default="auto", help="a model id from the catalog, or auto")
    parser.add_argument("--only", help="comma-separated scenario names")
    parser.add_argument("--server", help="address of a running API, to be asked as a guest")
    parser.add_argument("--out", type=Path, help="folder for sheets and transcripts")
    parser.add_argument("--draw-only", action="store_true", help="only save the sheets")
    parser.add_argument(
        "--pause", type=float, default=0, help="seconds between scenarios, for rate-limited models"
    )
    options = parser.parse_args()
    if options.draw_only and not options.out:
        parser.error("--draw-only needs --out")
    return options


@asynccontextmanager
async def _agent_in_process() -> AsyncIterator[Agent]:
    services = build_services(Settings())
    keys = server_keys(services.settings)

    async def run(request: AgentRunRequest) -> AsyncIterator[AgentEvent]:
        chain = services.gateway.open_chain(request.model, keys)
        async for event in services.runner.start(request, chain):
            yield event
        for failure in chain.failures:
            print(f"\nskipped {failure.route.spec.model}: {failure.error}")

    try:
        await services.sandbox.start()
        yield run
    finally:
        await services.aclose()


@asynccontextmanager
async def _agent_on(server: str) -> AsyncIterator[Agent]:
    async with httpx.AsyncClient(base_url=server, timeout=120) as client:

        async def run(request: AgentRunRequest) -> AsyncIterator[AgentEvent]:
            body = request.to_wire()
            async with client.stream("POST", "/api/agent/runs", json=body) as response:
                response.raise_for_status()
                async for line in response.aiter_lines():
                    if line.startswith("data:"):
                        yield EVENT.validate_json(line.removeprefix("data:"))

        yield run


async def _evaluate(
    scenario: Scenario, agent: Agent, options: argparse.Namespace
) -> tuple[int, int]:
    sheet = Sheet()
    check = scenario.draw(sheet)
    request = AgentRunRequest.model_validate(
        {
            "version": PROTOCOL_VERSION,
            "instruction": scenario.instruction,
            "model": options.model,
            "canvas": sheet.canvas(),
            "notes": sheet.notes(),
            **scenario.settings,
        }
    )
    started_at = time.monotonic()
    events = [event async for event in agent(request)]
    seconds = time.monotonic() - started_at

    if options.out:
        _save_images(sheet, options.out, scenario.name)
        transcript = [event.to_wire() for event in events]
        (options.out / f"{scenario.name}.json").write_text(
            json.dumps(transcript, indent=2, ensure_ascii=False), encoding="utf-8"
        )

    result = Result(
        proposals=[event.proposal for event in events if isinstance(event, ProposalEvent)],
        chat="".join(event.text for event in events if isinstance(event, MessageDelta)).strip(),
        requested_notes=[
            id_ for event in events if isinstance(event, NotesRequested) for id_ in event.note_ids
        ],
    )
    checks = check(result) | {"run completed": not isinstance(events[-1], RunFailed)}
    _print_report(scenario, events, checks, seconds)
    return sum(checks.values()), len(checks)


def _save_images(sheet: Sheet, folder: Path, name: str) -> None:
    for number, png in enumerate(sheet.pngs(), start=1):
        suffix = "" if number == 1 else f"-{number}"
        (folder / f"{name}{suffix}.png").write_bytes(png)


def _print_report(
    scenario: Scenario, events: list[AgentEvent], checks: dict[str, bool], seconds: float
) -> None:
    model = next((e.model.label for e in events if isinstance(e, RunStarted)), "no model")
    tokens = events[-1].usage if isinstance(events[-1], RunCompleted) else None
    used = f"{tokens.input_tokens}+{tokens.output_tokens} tokens" if tokens else ""
    print(f"\n{scenario.name}  [{model}, {seconds:.1f} s, {used}]")
    for event in events:
        if isinstance(event, Activity) and event.status == "error":
            print(f"    repaired: {event.label}")
        elif isinstance(event, RunFailed):
            print(f"    FAILED: {event.error.code}")
    for name, ok in checks.items():
        print(f"  {'ok  ' if ok else 'MISS'} {name}")


if __name__ == "__main__":
    asyncio.run(main())
