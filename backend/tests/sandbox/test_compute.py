"""What people ask InnKI to work out, checked against known answers."""

import pytest

from app.sandbox import Sandbox


async def compute(sandbox: Sandbox, expression: str) -> str:
    result = await sandbox.run_compute(expression)
    assert result.ok, result.error
    assert result.error is None
    return result.text


async def test_lists_all_subsets_ordered_by_size(sandbox: Sandbox) -> None:
    result = await sandbox.run_compute("powerset({3, 1, 2})")
    assert result.text == "{∅, {1}, {2}, {3}, {1, 2}, {1, 3}, {2, 3}, {1, 2, 3}}"
    assert result.latex is not None
    assert result.latex.startswith(r"\{\varnothing, \{1\}, \{2\}, \{3\}, \{1, 2\}")


async def test_filters_subsets_in_a_stable_order(sandbox: Sandbox) -> None:
    expression = "[s for s in powerset({1, 2, 3, 4}) if sum(s) == 5]"
    assert await compute(sandbox, expression) == "[{1, 4}, {2, 3}]"


async def test_computes_a_sequence_of_iterated_functions(sandbox: Sandbox) -> None:
    assert await compute(sandbox, "iterate(lambda f: simplify(f/(1 - f)), x/(1 - x), 3)") == (
        "[x/(1 - x), x/(1 - 2*x), x/(1 - 3*x), x/(1 - 4*x)]"
    )


async def test_lays_out_results_as_a_table(sandbox: Sandbox) -> None:
    result = await sandbox.run_compute("table([(n, n**2) for n in range(1, 4)], ['n', 'f_n(x)'])")
    assert result.text == "| n | f_n(x) |\n| --- | --- |\n| 1 | 1 |\n| 2 | 4 |\n| 3 | 9 |"
    assert result.latex == (
        r"\begin{array}{c|c} n & \text{f\_n(x)} \\ \hline 1 & 1 \\ 2 & 4 \\ 3 & 9 \end{array}"
    )


@pytest.mark.parametrize(
    ("expression", "expected"),
    [
        # Exact arithmetic
        ("1/3 + 1/6", "1/2"),
        ("2**-1", "1/2"),
        ("0.1 + 0.2", "0.3"),
        ("sqrt(8)", "2*sqrt(2) ≈ 2.828427125"),
        ("N(pi, 20)", "3.1415926535897932385"),
        ("N(exp(-100), 3)", "3.72e-44"),
        ("2 ^ 3", "1"),
        # Calculus
        ("diff(x**2*sin(x), x)", "x**2*cos(x) + 2*x*sin(x)"),
        ("integrate(1/(x**2 + 1), (x, -oo, oo))", "pi ≈ 3.141592654"),
        ("integrate(1/x, (x, 0, 1))", "oo"),
        ("integrate(sin(x)**3*cos(x)**2, x)", "cos(x)**5/5 - cos(x)**3/3"),
        ("limit(sin(x)/x, x, 0)", "1"),
        ("limit(1/x, x, 0, '+')", "oo"),
        ("limit((1 + 1/n)**n, n, oo)", "E ≈ 2.718281828"),
        ("summation(k, (k, 1, n))", "n**2/2 + n/2"),
        ("series(exp(x), x, 0, 3)", "1 + x + x**2/2 + O(x**3)"),
        # Equations
        ("solve(x**2 == 4, x)", "[-2, 2]"),
        ("solve([x + y == 3, x - y == 1], [x, y])", "{x: 2, y: 1}"),
        ("solveset(x**2 - 1, x)", "{-1, 1}"),
        ("nsolve(cos(x) - x, x, 1)", "0.739085133215161"),
        ("dsolve(diff(f(x), x) == f(x), f(x))", "f(x) = C1*exp(x)"),
        ("N(solve(x**3 - 3*x + 1, x), 4)", "[0.3473, 1.532, -1.879]"),
        ("0 < x < 5", "(x > 0) & (x < 5)"),
        # Matrices
        ("det([[1, 2], [3, 4]])", "-2"),
        ("inverse([[1, 2], [3, 4]])", "[[-2, 1], [3/2, -1/2]]"),
        ("rref([[1, 2, 3], [4, 5, 6]])", "[[1, 0, -1], [0, 1, 2]]"),
        ("eigenvals([[2, 1], [1, 2]])", "{3: 1, 1: 1}"),
        ("Matrix([[1, 2], [3, 4]]) * Matrix([1, 1])", "[[3], [7]]"),
        ("Matrix(2, 2, lambda i, j: i + j)", "[[0, 1], [1, 2]]"),
        ("Matrix([[1, 2], [3, 4]])[0, 1]", "2"),
        # Number theory
        ("factorint(360)", "{2: 3, 3: 2, 5: 1}"),
        ("pow(2, 10**9, 7)", "2"),
        ("crt([3, 5, 7], [2, 3, 2])", "(23, 105)"),
        ("to_base(10, 2)", "1010"),
        ("[k for k in range(20) if isprime(k)]", "[2, 3, 5, 7, 11, 13, 17, 19]"),
        # Collections
        ("combinations({3, 1, 2}, 2)", "[(1, 2), (1, 3), (2, 3)]"),
        ("len(permutations('abc'))", "6"),
        ("cartesian({1, 2}, {A, B})", "[(1, A), (1, B), (2, A), (2, B)]"),
        ("{1, 2, 3} & {2, 3, 4}", "{2, 3}"),
        ("{{2, 3}, {1}, {1, 2}}", "{{1}, {1, 2}, {2, 3}}"),
        ("set()", "∅"),
        ("compose(lambda x: x + 1, lambda x: 2*x)(5)", "11"),
        ("sorted({3, 1, 2}, reverse=True)", "[3, 2, 1]"),
        ("max([3, 1/2, sqrt(2)])", "3"),
        # Equality
        ("is_equal((x + 1)**2, x**2 + 2*x + 1)", "True"),
        ("is_equal((x + 1)**2, x**2 + 1)", "False"),
        ("a == 'a'", "True"),
        ("0.5*2 == 1", "True"),
    ],
)
async def test_known_answers(sandbox: Sandbox, expression: str, expected: str) -> None:
    assert await compute(sandbox, expression) == expected


@pytest.mark.parametrize(
    ("expression", "expected"),
    [
        ("adjacency_list([(1, 2), (2, 3)])", "{1: [2], 2: [1, 3], 3: [2]}"),
        ("adjacency_list([(1, 2), (2, 3)], directed=True)", "{1: [2], 2: [3], 3: []}"),
        ("adjacency_list([(A, B, 5)])", "{A: [(B, 5)], B: [(A, 5)]}"),
        ("adjacency_matrix({A: [B, C], B: [A], C: [A]})", "[[0, 1, 1], [1, 0, 0], [1, 0, 0]]"),
        ("adjacency_matrix([(A, B)], nodes=[B, A, C])", "[[0, 1, 0], [1, 0, 0], [0, 0, 0]]"),
        ("adjacency_list(Matrix([[0, 1], [0, 0]]))", "{0: [1], 1: []}"),
        ("bfs({1: [2, 3], 2: [4], 3: [4]}, 1)", "[1, 2, 3, 4]"),
        ("dfs({1: [2, 3], 2: [4], 3: [4]}, 1)", "[1, 2, 4, 3]"),
        ("shortest_path([(A, B, 4), (A, C, 1), (C, B, 2)], A, B)", "(3, [A, C, B])"),
    ],
)
async def test_graphs(sandbox: Sandbox, expression: str, expected: str) -> None:
    assert await compute(sandbox, expression) == expected


async def test_graph_nodes_named_like_constants_are_letters(sandbox: Sandbox) -> None:
    result = await sandbox.run_compute("adjacency_list([(D, E), (E, F), (A, I)])")
    assert result.text == "{A: [I], D: [E], E: [D, F], F: [E], I: [A]}"
    assert result.latex is not None
    assert r"E : \left[D, F\right]" in result.latex


@pytest.mark.parametrize(
    ("expression", "advice"),
    [
        ("Matrix([[1, 2], [3, 4]]).det()", "det(M)"),
        ("S = {1, 2, 3}", "one expression"),
        ("symbols('x y')", "already are symbols"),
        ("factr(x**2 - 1)", "Did you mean factor?"),
        ("x ^ 2", "**"),
        ("limit(1/x, x, 0)", "-oo from the left, oo from the right"),
        ("inverse([[1, 2], [2, 4]])", "not invertible"),
        ("integrate(1/x, (x, -1, 1))", "undefined"),
        ("solve(sin(x) == x/2, x)", "nsolve"),
        ("diff(lambda x: x**2, x)", "not the function lambda"),
        ("shortest_path([(A, B)], A, Z)", "Nodes: A, B"),
        ("sqrt({1, 2})", "sqrt does not accept a set"),
        ("1 if x > 2 else 0", "contains symbols"),
        ("[n for n in range(5) if And(x > 0, x < n)]", "contains symbols"),
        ("Matrix([[1, 2]]) * Matrix([[1, 2]])", "size mismatch"),
        ("1/0", "Division by zero"),
        ("(1 + ", "Syntax error"),
        ("a\0b", "Syntax error"),
        ("   ", "empty"),
    ],
)
async def test_errors_say_how_to_fix_the_expression(
    sandbox: Sandbox, expression: str, advice: str
) -> None:
    result = await sandbox.run_compute(expression)
    assert not result.ok
    assert (result.text, result.latex) == ("", None)
    assert result.error is not None
    assert advice in result.error
    assert len(result.error) <= 300
