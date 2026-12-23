"""Runs the real agent on drawn scenarios and scores what it does.

    python -m scripts.eval_agent                         # everything, model "auto"
    python -m scripts.eval_agent --model free --only plot,subsets
    python -m scripts.eval_agent --draw-only --out sheets

Uses the AI keys in backend/.env, so it costs money or free quota: a scenario takes two or three
model calls. They count as the caller's own keys, so every model can be chosen and the daily budget
does not apply. With --out, the sheets and full transcripts are saved for reading.
"""

import argparse
import asyncio
import json
import time
from pathlib import Path

from app.agent.protocol import (
    Activity,
    AgentRunRequest,
    MessageDelta,
    ProposalEvent,
    RunCompleted,
    RunFailed,
)
from app.core.config import Settings
from app.core.logging import configure_logging
from app.main import build_services, server_keys
from scripts.eval_scenarios import SCENARIOS, Result, Scenario
from scripts.eval_sheet import Sheet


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
            (options.out / f"{scenario.name}.png").write_bytes(sheet.png())
        return

    configure_logging("WARNING")
    services = build_services(Settings())
    passed = total = 0
    try:
        await services.sandbox.start()
        for i, scenario in enumerate(scenarios):
            if i:
                await asyncio.sleep(options.pause)
            scenario_passed, scenario_total = await _evaluate(scenario, services, options)
            passed, total = passed + scenario_passed, total + scenario_total
    finally:
        await services.aclose()
    print(f"\n{passed} of {total} checks passed")


def _parse_arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--model", default="auto", help="a model id from the catalog, or auto")
    parser.add_argument("--only", help="comma-separated scenario names")
    parser.add_argument("--out", type=Path, help="folder for sheets and transcripts")
    parser.add_argument("--draw-only", action="store_true", help="only save the sheets")
    parser.add_argument(
        "--pause", type=float, default=0, help="seconds between scenarios, for rate-limited models"
    )
    options = parser.parse_args()
    if options.draw_only and not options.out:
        parser.error("--draw-only needs --out")
    return options


async def _evaluate(scenario: Scenario, services, options: argparse.Namespace) -> tuple[int, int]:
    sheet = Sheet()
    check = scenario.draw(sheet)
    request = AgentRunRequest.model_validate(
        {"instruction": scenario.instruction, "model": options.model, "canvas": sheet.canvas()}
    )
    started_at = time.monotonic()
    keys = server_keys(services.settings)
    chain = services.gateway.open_chain(options.model, keys, is_guest=False)
    events = [event async for event in services.runner.start(request, chain)]
    seconds = time.monotonic() - started_at

    if options.out:
        (options.out / f"{scenario.name}.png").write_bytes(sheet.png())
        transcript = [event.to_wire() for event in events]
        (options.out / f"{scenario.name}.json").write_text(
            json.dumps(transcript, indent=2, ensure_ascii=False), encoding="utf-8"
        )

    result = Result(
        proposals=[event.proposal for event in events if isinstance(event, ProposalEvent)],
        chat="".join(event.text for event in events if isinstance(event, MessageDelta)).strip(),
    )
    checks = check(result) | {"run completed": isinstance(events[-1], RunCompleted)}
    _print_report(scenario, events, checks, seconds, chain)
    return sum(checks.values()), len(checks)


def _print_report(scenario, events, checks: dict[str, bool], seconds: float, chain) -> None:
    model = chain.pinned.spec.model if chain.pinned else "no model"
    tokens = events[-1].usage if isinstance(events[-1], RunCompleted) else None
    used = f"{tokens.input_tokens}+{tokens.output_tokens} tokens" if tokens else ""
    print(f"\n{scenario.name}  [{model}, {seconds:.1f} s, {used}]")
    for failure in chain.failures:
        print(f"    skipped {failure.route.spec.model}: {failure.error}")
    for event in events:
        if isinstance(event, Activity) and event.status == "error":
            print(f"    repaired: {event.label}")
        elif isinstance(event, RunFailed):
            print(f"    FAILED: {event.error.code}")
    for name, ok in checks.items():
        print(f"  {'ok  ' if ok else 'MISS'} {name}")


if __name__ == "__main__":
    asyncio.run(main())
