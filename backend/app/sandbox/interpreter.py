"""Evaluates one expression by walking its syntax tree.

Nothing is compiled or passed to ``eval``. The source is parsed with ``ast`` and each supported node
type has one branch in :meth:`Interpreter._evaluate`; everything else, attribute access above all,
is rejected there. Names come from the expression's own lambdas and comprehensions, then from the
curated namespace, and unknown single letters become symbols.
"""

import ast
import re
from collections.abc import Iterator, Mapping, Sequence
from difflib import get_close_matches
from typing import Any

import sympy
from sympy.matrices import MatrixBase

from . import operators
from .errors import ExpressionError
from .functions import CONSTANTS, FUNCTIONS, math_function
from .limits import MAX_ITEMS, MAX_TOTAL_ITEMS
from .values import Function, describe, freeze, from_quoted, items, simplify_integer

type Scope = Mapping[str, Any]

GREEK = (
    "alpha|beta|gamma|delta|epsilon|zeta|eta|theta|iota|kappa|lamda|mu|nu|xi|rho|sigma|tau"
    "|upsilon|phi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Sigma|Phi|Psi|Omega"
)
SYMBOL_NAME = re.compile(rf"(?:[A-Za-z]|{GREEK})(?:_?[0-9]{{1,3}}|_[A-Za-z0-9]{{1,3}})?")

# Names models reach for out of habit, with what to write instead.
HINTS = {
    "symbols": "Single letters already are symbols.",
    "Symbol": "Single letters already are symbols.",
    "Function": "Write f(x) directly for an unknown function.",
    "S": "Write the value directly.",
    "print": "The value of the expression is returned automatically.",
    "str": "Values are formatted automatically.",
    "lambdify": "Use N(...) or subs(...).",
    "nsimplify": "Write exact fractions such as 1/3.",
}

UNSUPPORTED = {
    ast.NamedExpr: "Assignments are not available. Inline the value.",
    ast.JoinedStr: "Formatted strings are not available. Use a list or table(rows, headers).",
    ast.Starred: "The * operator only works inside a call, list, tuple or set.",
}


def parse(source: str) -> ast.expr:
    """Parse one expression, or explain why the text is not one."""
    text = source.strip()
    if not text:
        raise ExpressionError("The expression is empty.")
    try:
        return ast.parse(text, mode="eval").body
    except (RecursionError, MemoryError):
        raise ExpressionError("The expression is nested too deeply.") from None
    except (SyntaxError, ValueError) as error:
        if _is_program(text):
            raise ExpressionError(
                "Write one expression, without assignments, statements or imports. "
                "Inline the values, for example powerset({1, 2, 3})."
            ) from None
        reason = error.msg if isinstance(error, SyntaxError) else "invalid characters"
        raise ExpressionError(f"Syntax error: {reason}.") from None


def _is_program(text: str) -> bool:
    try:
        ast.parse(text)
    except (SyntaxError, ValueError, RecursionError, MemoryError):
        return False
    return True


class Interpreter:
    """Evaluates a single expression and counts the elements it produces along the way."""

    def __init__(self) -> None:
        self._produced_items = 0

    def evaluate(self, source: str) -> Any:
        tree = parse(source)
        try:
            return self._evaluate(tree, {})
        except RecursionError:
            raise ExpressionError("The expression is nested too deeply.") from None

    def _evaluate(self, node: ast.expr, scope: Scope) -> Any:
        match node:
            case ast.Constant(value=value):
                return self._constant(value)
            case ast.Name(id=name):
                return self._name(name, scope)
            case ast.BinOp(left=left, op=op, right=right):
                result = operators.binary(
                    type(op), self._evaluate(left, scope), self._evaluate(right, scope)
                )
                return self._counted(result)
            case ast.UnaryOp(op=op, operand=operand):
                return operators.unary(type(op), self._evaluate(operand, scope))
            case ast.BoolOp(op=op, values=operands):
                return self._bool_op(op, operands, scope)
            case ast.Compare():
                return self._compare(node, scope)
            case ast.IfExp(test=test, body=body, orelse=orelse):
                chosen = body if operators.truth(self._evaluate(test, scope)) else orelse
                return self._evaluate(chosen, scope)
            case ast.Call():
                return self._counted(self._call(node, scope))
            case ast.Lambda():
                return self._lambda(node, scope)
            case ast.Subscript(value=value, slice=index):
                return self._subscript(self._evaluate(value, scope), self._index(index, scope))
            case ast.List(elts=elements):
                return self._elements(elements, scope)
            case ast.Tuple(elts=elements):
                return tuple(self._elements(elements, scope))
            case ast.Set(elts=elements):
                return {freeze(element) for element in self._elements(elements, scope)}
            case ast.Dict(keys=keys, values=values):
                return self._dict(keys, values, scope)
            case ast.ListComp(elt=element) | ast.GeneratorExp(elt=element):
                inner_scopes = self._iterate(node.generators, scope)
                return [self._evaluate(element, inner) for inner in inner_scopes]
            case ast.SetComp(elt=element, generators=generators):
                inner_scopes = self._iterate(generators, scope)
                return {freeze(self._evaluate(element, inner)) for inner in inner_scopes}
            case ast.DictComp(key=key, value=value, generators=generators):
                return {
                    freeze(self._evaluate(key, inner)): self._evaluate(value, inner)
                    for inner in self._iterate(generators, scope)
                }
            case ast.Attribute(attr=attribute):
                raise ExpressionError(
                    "Attribute access is not available. Use functions instead: "
                    f"{attribute if attribute in FUNCTIONS else 'det'}(M), not M.{attribute[:40]}."
                )
            case _:
                raise ExpressionError(UNSUPPORTED.get(type(node), "This syntax is not supported."))

    # Leaves ---------------------------------------------------------------------------------

    def _constant(self, value: object) -> Any:
        match value:
            case None | bool() | int():
                return value
            case float():
                return sympy.Float(repr(value))
            case str():
                return from_quoted(value)
            case complex():
                raise ExpressionError("Write complex numbers with I, for example 2 + 3*I.")
            case _:
                raise ExpressionError("This kind of literal is not supported.")

    def _name(self, name: str, scope: Scope) -> Any:
        if name in scope:
            return scope[name]
        if name in CONSTANTS:
            return CONSTANTS[name]
        # N, beta or gamma are functions when called and symbols otherwise.
        if SYMBOL_NAME.fullmatch(name):
            return sympy.Symbol(name)
        if name in FUNCTIONS:
            return FUNCTIONS[name]
        raise _unknown_name(name)

    # Calls ----------------------------------------------------------------------------------

    def _call(self, node: ast.Call, scope: Scope) -> Any:
        function = self._callee(node.func, scope)
        arguments = self._elements(node.args, scope)
        keywords = {}
        for keyword in node.keywords:
            if keyword.arg is None:
                raise ExpressionError("The ** operator is not supported in calls.")
            keywords[keyword.arg] = self._evaluate(keyword.value, scope)
        try:
            return simplify_integer(function(*arguments, **keywords))
        except (ExpressionError, RecursionError, MemoryError):
            raise
        except NotImplementedError:
            raise ExpressionError(
                f"{function.name} knows no exact method for this. "
                "Try a numeric one, such as nsolve(equation, x, guess)."
            ) from None
        except AttributeError:  # SymPy called a method that this kind of value does not have.
            given = ", ".join(describe(argument) for argument in arguments)
            raise ExpressionError(f"{function.name} does not accept {given}.") from None
        except Exception as error:  # SymPy raises many unrelated types for unsuitable input.
            reason = str(error).strip().split("\n")[0] or type(error).__name__
            raise ExpressionError(f"{function.name} failed: {reason}") from None

    def _callee(self, node: ast.expr, scope: Scope) -> Function:
        if isinstance(node, ast.Name) and node.id not in scope:
            if node.id in FUNCTIONS:
                return FUNCTIONS[node.id]
            if node.id in HINTS:
                raise _unknown_name(node.id)
            if len(node.id) == 1 and node.id not in CONSTANTS:
                return math_function(node.id, sympy.Function(node.id))
        value = self._evaluate(node, scope)
        if not isinstance(value, Function):
            raise ExpressionError(f"Cannot call {describe(value)}. Write * for multiplication.")
        return value

    def _lambda(self, node: ast.Lambda, scope: Scope) -> Function:
        spec = node.args
        if spec.posonlyargs or spec.kwonlyargs or spec.vararg or spec.kwarg or spec.defaults:
            raise ExpressionError("A lambda may only have plain parameters, without defaults.")
        names = [_checked_name(parameter.arg) for parameter in spec.args]

        def call(*arguments: Any) -> Any:
            if len(arguments) != len(names):
                raise ExpressionError(
                    f"A lambda with {len(names)} parameters was called with {len(arguments)}."
                )
            return self._evaluate(node.body, {**scope, **dict(zip(names, arguments, strict=True))})

        return Function("lambda", call)

    # Conditions -----------------------------------------------------------------------------

    def _bool_op(self, op: ast.boolop, operands: Sequence[ast.expr], scope: Scope) -> Any:
        decided_by = isinstance(op, ast.Or)
        value: Any = not decided_by
        for operand in operands:
            value = self._evaluate(operand, scope)
            if operators.truth(value) is decided_by:
                break
        return value

    def _compare(self, node: ast.Compare, scope: Scope) -> Any:
        results = []
        left = self._evaluate(node.left, scope)
        for op, comparator in zip(node.ops, node.comparators, strict=True):
            right = self._evaluate(comparator, scope)
            result = operators.compare(type(op), left, right)
            if result is False:
                return False
            results.append(result)
            left = right
        symbolic = [result for result in results if result is not True]
        return sympy.And(*symbolic) if symbolic else True

    # Collections ----------------------------------------------------------------------------

    def _elements(self, nodes: Sequence[ast.expr], scope: Scope) -> list[Any]:
        elements: list[Any] = []
        for node in nodes:
            if isinstance(node, ast.Starred):
                elements.extend(self._counted(items(self._evaluate(node.value, scope))))
            else:
                elements.append(self._evaluate(node, scope))
        return elements

    def _dict(
        self, keys: Sequence[ast.expr | None], values: Sequence[ast.expr], scope: Scope
    ) -> dict[Any, Any]:
        result = {}
        for key, value in zip(keys, values, strict=True):
            if key is None:
                raise ExpressionError("The ** operator is not supported in a dict.")
            result[freeze(self._evaluate(key, scope))] = self._evaluate(value, scope)
        return result

    def _iterate(self, generators: Sequence[ast.comprehension], scope: Scope) -> Iterator[Scope]:
        """Yield one scope per combination of the ``for`` clauses that passes the ``if`` clauses."""
        if not generators:
            yield scope
            return
        first, *rest = generators
        for item in items(self._evaluate(first.iter, scope)):
            self._count(1)
            inner = {**scope, **self._bind(first.target, item)}
            if all(operators.truth(self._evaluate(test, inner)) for test in first.ifs):
                yield from self._iterate(rest, inner)

    def _bind(self, target: ast.expr, value: Any) -> dict[str, Any]:
        match target:
            case ast.Name(id=name):
                return {_checked_name(name): value}
            case ast.Tuple(elts=targets) | ast.List(elts=targets):
                parts = items(value)
                if len(parts) != len(targets):
                    raise ExpressionError(
                        f"Cannot unpack {len(parts)} values into {len(targets)} names."
                    )
                bound: dict[str, Any] = {}
                for inner_target, part in zip(targets, parts, strict=True):
                    bound |= self._bind(inner_target, part)
                return bound
            case _:
                raise ExpressionError("A comprehension can only assign to plain names.")

    def _index(self, node: ast.expr, scope: Scope) -> Any:
        match node:
            case ast.Slice(lower=lower, upper=upper, step=step):
                bounds = (lower, upper, step)
                return slice(*(b if b is None else self._evaluate(b, scope) for b in bounds))
            case ast.Tuple(elts=parts):
                return tuple(self._index(part, scope) for part in parts)
            case _:
                return self._evaluate(node, scope)

    def _subscript(self, value: Any, index: Any) -> Any:
        if isinstance(value, sympy.FiniteSet):
            value = items(value)
        if not isinstance(value, list | tuple | range | dict | sympy.Tuple | MatrixBase):
            raise ExpressionError(f"Cannot index {describe(value)}. Lists and matrices can be.")
        try:
            return simplify_integer(value[index])
        except IndexError:
            raise ExpressionError("Index out of range. Indexes start at 0.") from None
        except KeyError:
            raise ExpressionError("That key is not in the dict.") from None
        except (TypeError, ValueError):
            raise ExpressionError(f"Invalid index for {describe(value)}.") from None

    # Accounting -----------------------------------------------------------------------------

    def _counted(self, value: Any) -> Any:
        if isinstance(value, list | tuple | set | frozenset | dict):
            if len(value) > MAX_ITEMS:
                raise ExpressionError(f"That collection has more than {MAX_ITEMS} elements.")
            self._count(len(value))
        return value

    def _count(self, amount: int) -> None:
        self._produced_items += amount
        if self._produced_items > MAX_TOTAL_ITEMS:
            raise ExpressionError(
                f"The expression produces more than {MAX_TOTAL_ITEMS} elements. Use smaller input."
            )


def _checked_name(name: str) -> str:
    if name.startswith("_") and name != "_":
        raise ExpressionError("Names cannot start with an underscore.")
    return name


def _unknown_name(name: str) -> ExpressionError:
    if name in HINTS:
        return ExpressionError(f"{name} is not available. {HINTS[name]}")
    similar = get_close_matches(name, [*FUNCTIONS, *CONSTANTS], n=1)
    suggestion = f" Did you mean {similar[0]}?" if similar else ""
    return ExpressionError(
        f"Unknown name {name[:40]!r}.{suggestion} Variables are single letters such as x or a_1; "
        "write products with *."
    )
