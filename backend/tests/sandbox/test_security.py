"""Attacks through the expression. Each must be answered with an error, by a healthy worker."""

import pytest

from app.sandbox import Sandbox, SandboxError

PAYLOAD = """'__import__("os").getcwd()'"""

ESCAPES = [
    "().__class__.__bases__[0].__subclasses__()",
    "(lambda: 0).__globals__",
    "x.func",
    "[c.real for c in [1]]",
    "__import__('os')",
    "__builtins__",
    "eval('1 + 1')",
    "exec('1')",
    "open('/etc/passwd')",
    "getattr(x, 'func')",
    "globals()",
    "type(1)",
    "lambdify(x, x)",
    "(lambda __class__: __class__)(1)",
    "[__x for __x in range(3)]",
    "[x for x[0] in [1]]",
    "(x := 1)",
    "f'{x.__class__}'",
    "(yield 1)",
    "import os",
]

# Every way text could reach a SymPy function, which would evaluate it as Python.
TEXT_INTO_SYMPY = [
    "sympify(TEXT)",
    "simplify(TEXT)",
    "simplify([TEXT])",
    "simplify((TEXT,))",
    "simplify({x: TEXT})",
    "expand([s for s in [TEXT]])",
    "subs(x, x, TEXT)",
    "subs(x, {x: TEXT})",
    "solve(x, TEXT)",
    "factor(x, extension=TEXT)",
    "dsolve(f(x), f(x), ics={x: TEXT})",
    "Matrix([[TEXT]])",
    "Matrix(1, 1, [TEXT])",
    "Matrix(1, 1, lambda i, j: TEXT)",
    "det([[TEXT]])",
    "N(TEXT)",
    "N([TEXT])",
    "N(x, TEXT)",
    "limit(x, x, 0, TEXT)",
    "limit(TEXT, x, 0)",
    "nsolve(TEXT, x, 1)",
    "nsolve(x, x, TEXT)",
    "is_equal(x, TEXT)",
    "Rational(TEXT)",
    "f(TEXT)",
    "x + TEXT",
    "TEXT * x",
    "-TEXT",
    "x < TEXT",
    "TEXT in Interval(0, 1)",
    "sum([x, TEXT])",
    "prod([TEXT])",
    "max([1, TEXT], key=simplify)",
    "round(TEXT)",
    "round(1/3, TEXT)",
    "abs(TEXT)",
    "int(TEXT)",
    "pow(TEXT, 2)",
    "gradient(x, [TEXT])",
    "jacobian([x], [TEXT])",
    "map(simplify, [TEXT])",
    "sorted([TEXT], key=simplify)",
    "iterate(simplify, TEXT, 2)",
    "compose(simplify, lambda v: TEXT)(x)",
    "(lambda f: f(TEXT))(simplify)",
    "shortest_path([(1, 2, TEXT)], 1, 2)",
]

CALLBACKS_INTO_SYMPY = [
    "simplify(x, measure=lambda e: 1)",
    "collect(x, x, lambda e: e)",
    "solve(lambda x: x, x)",
    "integrate(x, x, meijerg=True)",
    "simplify([lambda: 1])",
]

OVERSIZED = [
    "9**9**9**9",
    "(2**1000)**1000",
    "(1/3)**(10**9)",
    "2**(10**10/3)",
    "iterate(lambda v: v*v, 3, 60)",
    "factorial(10**9)",
    "fibonacci(10**12)",
    "N(pi, 10**8)",
    "range(10**30)",
    "[k for k in range(10**9)]",
    "[k for k in Integers]",
    "[0]*10**10",
    "iterate(lambda v: (*v, *v), (1,), 60)",
    "powerset(range(60))",
    "powerset(range(14))",
    "permutations(range(20))",
    "cartesian(*[range(100)]*10)",
    "zeros(10**6, 10**6)",
    "eye(10**9)",
    "Matrix(10**5, 10**5, lambda i, j: 0)",
    "(lambda f: f(f))(lambda f: f(f))",
    "2**100000",
    "[" * 1_000 + "]" * 1_000,
    "-" * 3_000 + "1",
    "+".join("x" for _ in range(3_000)),
    "1" * 1_000_000,
]


@pytest.mark.parametrize("expression", ESCAPES)
async def test_python_escape_routes_are_closed(sandbox: Sandbox, expression: str) -> None:
    assert not (await sandbox.run_compute(expression)).ok


@pytest.mark.parametrize("template", TEXT_INTO_SYMPY)
async def test_text_never_reaches_sympy(sandbox: Sandbox, template: str) -> None:
    result = await sandbox.run_compute(template.replace("TEXT", PAYLOAD))
    assert not result.ok
    # The audit hook would stop it too, but that is one layer too late.
    assert "generated code" not in (result.error or "")


@pytest.mark.parametrize("expression", CALLBACKS_INTO_SYMPY)
async def test_callbacks_never_reach_sympy(sandbox: Sandbox, expression: str) -> None:
    assert not (await sandbox.run_compute(expression)).ok


async def test_text_is_displayed_but_not_evaluated(sandbox: Sandbox) -> None:
    result = await sandbox.run_compute(f"[{PAYLOAD}]")
    assert result.text == '[__import__("os").getcwd()]'


@pytest.mark.parametrize(
    "expression", ["x.__class__", f"simplify({PAYLOAD})", "y = __import__('os')"]
)
async def test_plot_expressions_go_through_the_same_checks(
    sandbox: Sandbox, expression: str
) -> None:
    with pytest.raises(SandboxError):
        await sandbox.sample_functions([expression], 0, 1)


@pytest.mark.parametrize("expression", OVERSIZED, ids=lambda expression: expression[:40])
async def test_oversized_work_is_refused_up_front(sandbox: Sandbox, expression: str) -> None:
    result = await sandbox.run_compute(expression)
    assert not result.ok
    assert result.error is not None
    assert "Stopped after" not in result.error
    assert "too much memory" not in result.error
