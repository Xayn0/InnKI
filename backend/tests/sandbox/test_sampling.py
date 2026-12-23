"""Curves for plot_function: values, gaps and errors."""

import math

import pytest

from app.sandbox import Sandbox, SandboxError


async def test_samples_evenly_including_both_ends(sandbox: Sandbox) -> None:
    [parabola, line] = await sandbox.sample_functions(["x**2", "2*x"], -1, 1, samples=5)
    assert parabola.label == "x**2"
    assert parabola.points == [(-1, 1), (-0.5, 0.25), (0, 0), (0.5, 0.25), (1, 1)]
    assert line.points[0] == (-1, -2)


async def test_values_outside_the_domain_are_gaps(sandbox: Sandbox) -> None:
    [curve] = await sandbox.sample_functions(["sqrt(x)"], -1, 1, samples=3)
    assert curve.points == [(-1, None), (0, 0), (1, 1)]


async def test_a_pole_breaks_the_curve_but_a_zero_does_not(sandbox: Sandbox) -> None:
    [tangent, cubic] = await sandbox.sample_functions(["tan(x)", "x**3 - x"], -2, 2, samples=100)
    gaps = [x for x, y in tangent.points if y is None]
    assert gaps == pytest.approx([-math.pi / 2, math.pi / 2], abs=0.05)
    assert all(y is not None for _, y in cubic.points)


@pytest.mark.parametrize("expression", ["y = x + 1", "f(x) = x + 1", "y == x + 1"])
async def test_accepts_a_formula_with_its_left_side(sandbox: Sandbox, expression: str) -> None:
    [curve] = await sandbox.sample_functions([expression], 0, 1, samples=2)
    assert curve.points == [(0, 1), (1, 2)]


async def test_plots_the_result_of_symbolic_math(sandbox: Sandbox) -> None:
    [curve] = await sandbox.sample_functions(["diff(x**3, x)"], 0, 1, samples=2)
    assert curve.points == [(0, 0), (1, 3)]


@pytest.mark.parametrize(
    ("expression", "reason"),
    [("a*x", "Give a value for a"), ("[x, 1]", "not a list"), ("x >", "Syntax error")],
)
async def test_names_the_expression_that_cannot_be_plotted(
    sandbox: Sandbox, expression: str, reason: str
) -> None:
    with pytest.raises(SandboxError, match=reason) as caught:
        await sandbox.sample_functions(["x", expression], 0, 1)
    assert expression in str(caught.value)


@pytest.mark.parametrize(
    ("expressions", "x_min", "x_max", "samples"),
    [
        ([], 0, 1, 10),
        (["x"] * 50, 0, 1, 10),
        (["x"], 1, 1, 10),
        (["x"], 0, math.inf, 10),
        (["x"], math.nan, 1, 10),
        (["x"], 0, 1, 1),
        (["x"], 0, 1, 10**9),
    ],
)
async def test_rejects_unusable_ranges(
    sandbox: Sandbox, expressions: list[str], x_min: float, x_max: float, samples: int
) -> None:
    with pytest.raises(SandboxError):
        await sandbox.sample_functions(expressions, x_min, x_max, samples=samples)
