"""The reference is all the model knows about the language, so everything it mentions must work."""

import re

import pytest

from app.sandbox import Sandbox
from app.sandbox.functions import FUNCTIONS

EXAMPLES = [
    "solve(x**2 == 4, x)",
    "solve([x + y == 3, x - y == 1], [x, y])",
    "nsolve(cos(x) - x, x, 1)",
    "dsolve(diff(f(x), x) == f(x), f(x))",
    "rsolve(y(n) - 2*y(n - 1), y(n), {y(0): 1})",
    "limit(e, x, 0, '+')",
    "real_root(x, 3)",
    "Piecewise((x, x > 0), (0, True))",
    "Matrix([[1, 2], [3, 4]])",
    "to_base(10, 2)",
    "powerset({1, 2, 3})",
    "iterate(lambda f: simplify(f/(1 - f)), x/(1 - x), 6)",
    "table([(n, n**2) for n in range(1, 8)], ['n', 'f(n)'])",
]


@pytest.mark.parametrize("example", EXAMPLES)
async def test_examples_work_as_printed(sandbox: Sandbox, example: str) -> None:
    assert example in Sandbox.COMPUTE_REFERENCE
    result = await sandbox.run_compute(example)
    assert result.ok, result.error


def test_every_function_that_is_called_exists() -> None:
    called = set(re.findall(r"\b([A-Za-z_]\w+)\(", Sandbox.COMPUTE_REFERENCE))
    assert len(called) > 30
    assert called <= FUNCTIONS.keys()


@pytest.mark.parametrize("topic", ["Algebra", "Functions", "Logic"])
def test_every_function_that_is_listed_exists(topic: str) -> None:
    [line] = re.findall(rf"^{topic}: (.*)$", Sandbox.COMPUTE_REFERENCE, flags=re.MULTILINE)
    without_arguments = re.sub(r"\((?:[^()]|\([^()]*\))*\)", "", line)
    assert set(without_arguments.split()) <= FUNCTIONS.keys()
