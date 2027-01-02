COMPUTE_REFERENCE = """\
One exact SymPy expr (no assignments/methods: det(M), not M.det()).
1/3 exact; N(v,d) decimals; ** powers; == eq; is_equal(a,b) test.
Symbols: x,n,a_1,theta; f(x) fn; E,I,pi,oo constants; quote labels ('node 1').
Algebra: simplify expand factor cancel apart together collect trigsimp subs(e,x,2) \
degree coeffs(p,x) roots quo rem
Solving: solve(x**2 == 4, x) solve([x + y == 3, x - y == 1], [x, y]) solveset linsolve \
nsolve(cos(x) - x, x, 1) dsolve(diff(f(x), x) == f(x), f(x)) \
rsolve(y(n) - 2*y(n - 1), y(n), {y(0): 1})
Calculus: diff(e,x,2) integrate(e,x) limit(e, x, 0, '+') series(e,x,0,6) \
summation(e,(k,1,n)) product gradient(e,[x,y]) jacobian hessian
Functions: sqrt real_root(x, 3) exp log(x,b) ln sin cos tan asin acos atan sinh cosh tanh \
Abs sign floor ceiling gamma erf Piecewise((x, x > 0), (0, True)) re im conjugate
Matrices: Matrix([[1, 2], [3, 4]]) det inverse transpose rref pivots rank nullspace \
columnspace eigenvals eigenvects diagonalize charpoly(M,x) trace dot cross norm eye(n) \
zeros diag lu qr
NT: gcd lcm factorint divisors isprime nextprime primerange(a,b) totient pow(b,e,m) \
mod_inverse(a,m) crt factorial binomial fibonacci to_base(10, 2)
Seq/sets: powerset({1, 2, 3}) combinations(S,2) permutations(S) cartesian(A,B) \
iterate(lambda f: simplify(f/(1 - f)), x/(1 - x), 6) compose(f,g)(x) \
table([(n, n**2) for n in range(1, 8)], ['n', 'f(n)'])
Graphs: adjacency_matrix(g) adjacency_list(g) bfs(g,A) dfs(g,A) shortest_path(g,A,C)
Logic: And Or Not Implies simplify_logic
"""
