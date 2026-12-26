import faulthandler
import json
import sys
from typing import Any, BinaryIO

from .formatting import format_result
from .interpreter import Interpreter
from .lockdown import install_audit_hook, limit_resources
from .sampling import sample
from .values import MAX_TEXT_LENGTH, WORKER_MEMORY_BYTES, ExpressionError

WATCHDOG_GRACE_S = 2.0

WARM_UP = (
    "integrate(exp(-x**2) * cos(x), (x, -oo, oo))",
    "N(solve(x**5 - x - 1, x))",
    "simplify(sin(x)**2 + cos(x)**2)",
    "limit(sin(x)/x, x, 0)",
    "series(exp(x), x, 0, 3)",
    "dsolve(diff(f(x), x) - f(x), f(x))",
    "eigenvals([[2, 1], [1, 2]])",
    "summation(1/k**2, (k, 1, oo))",
)


def handle(job: dict[str, Any]) -> dict[str, Any]:
    try:
        match job["kind"]:
            case "compute":
                text, latex = format_result(Interpreter().evaluate(job["expression"]))
                return {"ok": True, "text": text, "latex": latex}
            case "sample":
                bounds = (job["x_min"], job["x_max"], job["samples"])
                curves = [sample(expression, *bounds) for expression in job["expressions"]]
                return {"ok": True, "curves": curves}
            case unknown:
                raise ValueError(f"Unknown job kind: {unknown}")
    except ExpressionError as error:
        return {"ok": False, "error": str(error)}
    except MemoryError:
        raise
    except Exception as error:
        reason = str(error).strip().split("\n")[0] or type(error).__name__
        return {"ok": False, "error": f"The evaluation failed: {reason}"}


def serve(jobs: BinaryIO, answers: BinaryIO) -> None:
    _send(answers, {"ok": True})
    for line in jobs:
        job = json.loads(line)
        faulthandler.dump_traceback_later(job["timeout_s"] + WATCHDOG_GRACE_S, exit=True)
        answer = handle(job)
        faulthandler.cancel_dump_traceback_later()
        _send(answers, answer)


def _send(answers: BinaryIO, answer: dict[str, Any]) -> None:
    answers.write(json.dumps(answer, allow_nan=False).encode() + b"\n")
    answers.flush()


def main() -> None:
    answers = sys.stdout.buffer
    sys.stdout = sys.stderr
    sys.set_int_max_str_digits(MAX_TEXT_LENGTH)
    for expression in WARM_UP:
        format_result(Interpreter().evaluate(expression))
    limit_resources(WORKER_MEMORY_BYTES)
    install_audit_hook()
    serve(sys.stdin.buffer, answers)


if __name__ == "__main__":
    main()
