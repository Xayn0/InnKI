"""Graphs, given in whichever form is on the page: an edge list, an adjacency list or a matrix.

- edge list: ``[(A, B), (B, C)]``, or ``[(A, B, 5), ...]`` with weights
- adjacency list: ``{A: [B, C], B: [A]}``, taken as written, so an undirected edge appears twice
- adjacency matrix: ``Matrix([[0, 1], [1, 0]])``, with nodes 0, 1, 2, ...
"""

import heapq
from collections import deque
from dataclasses import dataclass
from itertools import count
from typing import Any

import sympy
from sympy.matrices import MatrixBase

from ..errors import ExpressionError
from ..operators import truth
from ..values import Function, Text, describe, freeze, items, simplify_integer, sort_key
from .gate import helper_functions

MAX_NODES = 1_000


@dataclass(frozen=True)
class Graph:
    """Neighbours with edge weights, in the order they should be visited."""

    neighbours: dict[Any, dict[Any, Any]]

    def require(self, node: Any) -> Any:
        node = _as_node(node)
        if node not in self.neighbours:
            raise ExpressionError(f"{_name(node)} is not a node. Nodes: {self._names()}.")
        return node

    def _names(self) -> str:
        return ", ".join(_name(node) for node in list(self.neighbours)[:20])


def _name(node: Any) -> str:
    return node.value if isinstance(node, Text) else str(node)


def _as_node(value: Any) -> Any:
    # E and I are numbers to SymPy, but in a graph they are the letters after D and H.
    return sympy.Symbol(str(value)) if value in (sympy.E, sympy.I) else freeze(value)


def read_graph(source: Any, directed: Any = False, nodes: Any = None) -> Graph:
    match source:
        case dict():
            edges = [
                (_as_node(node), *_neighbour(entry))
                for node, neighbours in source.items()
                for entry in _entries(neighbours)
            ]
            isolated, directed = list(source), True
        case MatrixBase():
            if not source.is_square:
                raise ExpressionError("An adjacency matrix must be square.")
            size = source.rows
            edges = [
                (i, j, simplify_integer(source[i, j]))
                for i in range(size)
                for j in range(size)
                if source[i, j] != 0
            ]
            isolated, directed = list(range(size)), True
        case list() | tuple() | set() | frozenset():
            edges = [_edge(entry) for entry in items(source)]
            isolated = []
        case _:
            raise ExpressionError(
                f"Expected edges such as [(A, B), (B, C)], got {describe(source)}."
            )

    known = {_as_node(node) for node in isolated} | {end for edge in edges for end in edge[:2]}
    order = sorted(known, key=sort_key)
    if nodes is not None:
        chosen = [_as_node(node) for node in items(nodes)]
        if missing := known - set(chosen):
            raise ExpressionError(f"nodes is missing {_name(sorted(missing, key=sort_key)[0])}.")
        order = chosen
    if len(order) > MAX_NODES:
        raise ExpressionError(f"A graph can have at most {MAX_NODES} nodes.")

    neighbours: dict[Any, dict[Any, Any]] = {node: {} for node in order}
    for start, end, weight in edges:
        neighbours[start][end] = weight
        if not truth(directed):
            neighbours[end][start] = weight
    if not isinstance(source, dict):
        position = {node: index for index, node in enumerate(order)}
        neighbours = {
            node: dict(sorted(ends.items(), key=lambda entry: position[entry[0]]))
            for node, ends in neighbours.items()
        }
    return Graph(neighbours)


def _entries(neighbours: Any) -> list[Any]:
    return list(neighbours.items()) if isinstance(neighbours, dict) else items(neighbours)


def _neighbour(entry: Any) -> tuple[Any, Any]:
    if isinstance(entry, tuple) and len(entry) == 2:
        return _as_node(entry[0]), entry[1]
    return _as_node(entry), 1


def _edge(entry: Any) -> tuple[Any, Any, Any]:
    parts = items(entry)
    if len(parts) not in (2, 3):
        raise ExpressionError("An edge is (from, to) or (from, to, weight).")
    return _as_node(parts[0]), _as_node(parts[1]), parts[2] if len(parts) == 3 else 1


def adjacency_matrix(graph: Any, nodes: Any = None, directed: Any = False) -> Any:
    neighbours = read_graph(graph, directed, nodes).neighbours
    if len(neighbours) > 50:
        raise ExpressionError("An adjacency matrix is limited to 50 nodes.")
    return sympy.ImmutableMatrix(
        [[ends.get(node, 0) for node in neighbours] for ends in neighbours.values()]
    )


def adjacency_list(graph: Any, nodes: Any = None, directed: Any = False) -> dict[Any, list[Any]]:
    neighbours = read_graph(graph, directed, nodes).neighbours
    is_weighted = any(weight != 1 for ends in neighbours.values() for weight in ends.values())
    return {
        node: list(ends.items()) if is_weighted else list(ends) for node, ends in neighbours.items()
    }


def breadth_first(graph: Any, start: Any, directed: Any = False) -> list[Any]:
    """Nodes in the order breadth-first search visits them."""
    network = read_graph(graph, directed)
    start = network.require(start)
    seen, queue = {start: None}, deque([start])
    while queue:
        for end in network.neighbours[queue.popleft()]:
            if end not in seen:
                seen[end] = None
                queue.append(end)
    return list(seen)


def depth_first(graph: Any, start: Any, directed: Any = False) -> list[Any]:
    """Nodes in the order depth-first search first visits them."""
    network = read_graph(graph, directed)
    visited: dict[Any, None] = {}
    stack = [network.require(start)]
    while stack:
        node = stack.pop()
        if node not in visited:
            visited[node] = None
            stack.extend(reversed(network.neighbours[node]))
    return list(visited)


def shortest_path(graph: Any, start: Any, end: Any, directed: Any = False) -> tuple[Any, list[Any]]:
    """Dijkstra's algorithm. Returns (total length, nodes along the path)."""
    network = read_graph(graph, directed)
    start, end = network.require(start), network.require(end)
    if any(
        not isinstance(weight, int | sympy.Expr) or not truth(weight >= 0)
        for ends in network.neighbours.values()
        for weight in ends.values()
    ):
        raise ExpressionError("shortest_path needs weights that are numbers and not negative.")

    tie_breaker = count()  # Nodes themselves are not comparable.
    queue = [(0, next(tie_breaker), start, None)]
    came_from: dict[Any, Any] = {}
    while queue:
        distance, _, node, previous = heapq.heappop(queue)
        if node in came_from:
            continue
        came_from[node] = previous
        if node == end:
            return distance, _walk_back(came_from, end)
        for neighbour, weight in network.neighbours[node].items():
            if neighbour not in came_from:
                heapq.heappush(queue, (distance + weight, next(tie_breaker), neighbour, node))
    raise ExpressionError(f"There is no path from {_name(start)} to {_name(end)}.")


def _walk_back(came_from: dict[Any, Any], end: Any) -> list[Any]:
    path = [end]
    while (previous := came_from[path[-1]]) is not None:
        path.append(previous)
    return path[::-1]


FUNCTIONS: dict[str, Function] = helper_functions(
    {
        "adjacency_matrix": adjacency_matrix,
        "adjacency_list": adjacency_list,
        "bfs": breadth_first,
        "dfs": depth_first,
        "shortest_path": shortest_path,
    }
)
