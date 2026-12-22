"""The language reference shown to the model. Tests check that what it promises works."""

COMPUTE_REFERENCE = """\
Evaluates ONE Python-style expression with exact SymPy math and returns its value.

Syntax: numbers, + - * / // % **, comparisons, and/or/not, x if c else y, lists, tuples, sets, \
dicts, indexing, comprehensions, lambda. No assignments, no attributes or methods: write det(M), \
not M.det().
- 1/3 stays exact; N(value, digits) gives decimals. ^ is XOR, powers are **.
- Unknown single letters (x, n, a_1, theta) are symbols; f(x) is an unknown function. \
E (Euler's number, not e), I, pi, oo are constants. Quote other labels: 'node 1', 'E'.
- == between expressions builds an equation for solve. To test equality use is_equal(a, b).

Algebra: simplify expand factor cancel apart together collect trigsimp subs(e, x, 2) degree \
coeffs(p, x) roots quo rem
Solving: solve(x**2 == 4, x), solve([x + y == 3, x - y == 1], [x, y]), solveset, linsolve, \
nsolve(cos(x) - x, x, 1), dsolve(diff(f(x), x) == f(x), f(x)), \
rsolve(y(n) - 2*y(n - 1), y(n), {y(0): 1})
Calculus: diff(e, x), diff(e, x, 2), integrate(e, x), integrate(e, (x, 0, 1)), \
limit(e, x, 0), limit(e, x, 0, '+'), series(e, x, 0, 6), summation(e, (k, 1, n)), \
product, gradient(e, [x, y]), jacobian, hessian
Functions: sqrt real_root(x, 3) exp log(x, base) ln sin cos tan asin acos atan sinh cosh tanh \
Abs sign floor ceiling gamma erf Piecewise((x, x > 0), (0, True)) re im conjugate
Matrices (Matrix or list of rows; M*M, M**2): Matrix([[1, 2], [3, 4]]) det inverse transpose \
rref pivots rank nullspace columnspace eigenvals eigenvects diagonalize charpoly(M, x) trace \
dot cross norm eye(n) zeros diag lu qr
Number theory: gcd lcm factorint divisors isprime nextprime primerange(a, b) totient \
pow(b, e, m) mod_inverse(a, m) crt(moduli, remainders) factorial binomial fibonacci \
to_base(10, 2)
Sets and lists: powerset({1, 2, 3}) combinations(S, 2) permutations(S) cartesian(A, B) | & - \
range len sum prod min max sorted(v, key=f) reversed list set zip enumerate map filter any all \
abs round
Sequences: iterate(f, x0, n) returns [x0, f(x0), ...] with n steps: \
iterate(lambda f: simplify(f/(1 - f)), x/(1 - x), 6). compose(f, g)(x) is f(g(x)).
Tables: table([(n, n**2) for n in range(1, 8)], ['n', 'f(n)'])
Graphs, from edges [(A, B), (B, C)], weighted edges [(A, B, 5)], or {A: [B], B: [A]}: \
adjacency_matrix(g) adjacency_list(g) bfs(g, A) dfs(g, A), \
shortest_path(g, A, C) returns (length, path). Nodes are sorted. Edges are undirected unless \
directed=True; nodes=[A, B, C] sets the order and adds isolated nodes.
Logic: And Or Not Implies simplify_logic
"""
