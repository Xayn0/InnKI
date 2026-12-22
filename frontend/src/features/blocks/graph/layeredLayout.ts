/**
 * Layered layout for trees, recursion trees and DAGs: every edge points down.
 *
 * 1. Assign layers: longest path from a source, or distance from the first node when undirected.
 * 2. Order each layer depth first, which draws trees without crossings, then try to improve it.
 * 3. Set x so that parents sit centered above their children.
 *
 * Nodes are numbers from 0 to count - 1. Lookups by node use `!` because links only connect nodes
 * that exist and every node is in exactly one layer.
 */
import type { Point } from '@/features/canvas/model/types';
import type { GraphLayout, LayoutInput, Link, NodeShape } from './types';

const COLUMN_GAP = 26;
const ROW_GAP = 50;
const ORDER_SWEEPS = 6;
const POSITION_SWEEPS = 24;

export const layeredLayout: GraphLayout = ({ nodes, links, directed }) => {
  const downward = directed ? withoutCycles(nodes.length, links) : fromRoots(nodes.length, links);
  const layerOf = assignLayers(nodes.length, downward);
  const layers = orderLayers(layerOf, downward);
  const xs = positionLayers(layers, nodes, downward);
  const rowHeight = Math.max(...nodes.map((node) => node.height)) + ROW_GAP;
  return nodes.map((_, index): Point => ({ x: xs[index]!, y: layerOf[index]! * rowHeight }));
};

/* ------------------------------------------ Layers ------------------------------------------- */

/** Reverses the edges that close a cycle, so that "down" is well defined. */
function withoutCycles(count: number, links: LayoutInput['links']): Link[] {
  const state = new Array<'new' | 'open' | 'done'>(count).fill('new');
  const result: Link[] = [];
  const visit = (node: number) => {
    state[node] = 'open';
    for (const link of links) {
      if (link.from !== node || link.to === node) continue;
      if (state[link.to] === 'open') {
        result.push({ from: link.to, to: node });
        continue;
      }
      result.push(link);
      if (state[link.to] === 'new') visit(link.to);
    }
    state[node] = 'done';
  };
  for (const node of inRootOrder(count, links)) if (state[node] === 'new') visit(node);
  return result;
}

/** Nodes nothing points to come first. */
function inRootOrder(count: number, links: LayoutInput['links']): number[] {
  const targets = new Set(links.filter((link) => link.from !== link.to).map((link) => link.to));
  const nodes = Array.from({ length: count }, (_, index) => index);
  return [...nodes.filter((node) => !targets.has(node)), ...nodes.filter((n) => targets.has(n))];
}

/** Breadth-first from the first node of each component: edges lead away from the root. */
function fromRoots(count: number, links: LayoutInput['links']): Link[] {
  const depth = new Map<number, number>();
  for (let root = 0; root < count; root++) {
    if (depth.has(root)) continue;
    depth.set(root, 0);
    const queue = [root];
    for (const node of queue) {
      for (const { from, to } of links) {
        const next = from === node ? to : to === node ? from : undefined;
        if (next === undefined || depth.has(next)) continue;
        depth.set(next, depth.get(node)! + 1);
        queue.push(next);
      }
    }
  }
  return links.flatMap(({ from, to }) => {
    const difference = depth.get(to)! - depth.get(from)!;
    // Edges within a layer do not say which end is higher.
    if (difference === 0) return [];
    return difference > 0 ? { from, to } : { from: to, to: from };
  });
}

/** Longest path from a source. `links` must be acyclic. */
function assignLayers(count: number, links: readonly Link[]): number[] {
  const layerOf = new Array<number>(count).fill(0);
  for (let changed = true; changed;) {
    changed = false;
    for (const { from, to } of links) {
      if (layerOf[to]! > layerOf[from]!) continue;
      layerOf[to] = layerOf[from]! + 1;
      changed = true;
    }
  }
  // Move sources down to just above their children instead of leaving them all at the top.
  return layerOf.map((layer, node) => {
    if (links.some((link) => link.to === node)) return layer;
    const children = links.filter((link) => link.from === node).map((link) => layerOf[link.to]!);
    return children.length > 0 ? Math.min(...children) - 1 : layer;
  });
}

/* ------------------------------------------- Order -------------------------------------------- */

function orderLayers(layerOf: readonly number[], links: readonly Link[]): number[][] {
  let best = depthFirstOrder(layerOf, links);
  let fewestCrossings = countCrossings(best, links);
  let current = best;
  for (let sweep = 0; sweep < ORDER_SWEEPS && fewestCrossings > 0; sweep++) {
    current = sortByNeighbors(current, links, sweep % 2 === 0 ? 'parents' : 'children');
    const crossings = countCrossings(current, links);
    if (crossings < fewestCrossings) [best, fewestCrossings] = [current, crossings];
  }
  return best;
}

function depthFirstOrder(layerOf: readonly number[], links: readonly Link[]): number[][] {
  const layers = Array.from({ length: Math.max(0, ...layerOf) + 1 }, (): number[] => []);
  const visited = new Set<number>();
  const visit = (node: number) => {
    if (visited.has(node)) return;
    visited.add(node);
    layers[layerOf[node]!]!.push(node);
    for (const link of links) if (link.from === node) visit(link.to);
  };
  inRootOrder(layerOf.length, links).forEach(visit);
  return layers;
}

function sortByNeighbors(
  layers: readonly number[][],
  links: readonly Link[],
  side: 'parents' | 'children',
): number[][] {
  const rank = ranks(layers);
  const averageRank = (node: number) => {
    const neighbors = neighborsOf(node, links, side).map((neighbor) => rank.get(neighbor)!);
    return neighbors.length > 0 ? average(neighbors) : rank.get(node)!;
  };
  return layers.map((layer) => layer.toSorted((a, b) => averageRank(a) - averageRank(b)));
}

function countCrossings(layers: readonly number[][], links: readonly Link[]): number {
  const rank = ranks(layers);
  const layerOf = new Map(layers.flatMap((layer, index) => layer.map((node) => [node, index])));
  let crossings = 0;
  links.forEach((a, index) => {
    for (const b of links.slice(index + 1)) {
      if (layerOf.get(a.from) !== layerOf.get(b.from)) continue;
      const above = rank.get(a.from)! - rank.get(b.from)!;
      const below = rank.get(a.to)! - rank.get(b.to)!;
      if (above * below < 0) crossings++;
    }
  });
  return crossings;
}

/** Position of every node within its layer. */
function ranks(layers: readonly number[][]): Map<number, number> {
  return new Map(layers.flatMap((layer) => layer.map((node, rank) => [node, rank])));
}

/* ----------------------------------------- Positions ------------------------------------------ */

function positionLayers(
  layers: readonly number[][],
  nodes: readonly NodeShape[],
  links: readonly Link[],
): number[] {
  const xs = new Array<number>(nodes.length).fill(0);
  const place = (layer: readonly number[], wanted: (node: number) => number) => {
    const placed = spread(
      layer.map(wanted),
      layer.map((node) => nodes[node]!.width),
    );
    layer.forEach((node, index) => (xs[node] = placed[index]!));
  };

  for (const layer of layers) place(layer, () => 0);
  for (let sweep = 0; sweep < POSITION_SWEEPS; sweep++) {
    // Ending on an upward sweep leaves parents centered above their children.
    const upward = sweep % 2 === 1;
    const side = upward ? 'children' : 'parents';
    for (const layer of upward ? layers.toReversed() : layers) {
      place(layer, (node) => {
        const neighbors = neighborsOf(node, links, side);
        return neighbors.length > 0 ? average(neighbors.map((n) => xs[n]!)) : xs[node]!;
      });
    }
  }
  return xs;
}

/**
 * Positions as close as possible to the wanted ones, in the same order and without overlaps.
 * Items that would overlap are merged into a group that sits at its average (isotonic regression).
 */
function spread(wanted: readonly number[], widths: readonly number[]): number[] {
  let offset = 0;
  const offsets = widths.map((width, index) => {
    if (index > 0) offset += (widths[index - 1]! + width) / 2 + COLUMN_GAP;
    return offset;
  });

  const groups: Array<{ sum: number; count: number }> = [];
  wanted.forEach((position, index) => {
    let group = { sum: position - offsets[index]!, count: 1 };
    for (;;) {
      const previous = groups.at(-1);
      if (!previous || previous.sum / previous.count < group.sum / group.count) break;
      groups.pop();
      group = { sum: previous.sum + group.sum, count: previous.count + group.count };
    }
    groups.push(group);
  });
  const starts = groups.flatMap(({ sum, count }) => new Array<number>(count).fill(sum / count));
  return starts.map((start, index) => start + offsets[index]!);
}

/* ------------------------------------------- Shared ------------------------------------------- */

function neighborsOf(node: number, links: readonly Link[], side: 'parents' | 'children'): number[] {
  return side === 'parents'
    ? links.filter((link) => link.to === node).map((link) => link.from)
    : links.filter((link) => link.from === node).map((link) => link.to);
}

function average(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}
