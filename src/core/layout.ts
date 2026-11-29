/**
 * Deterministic, connection-aware canvas layout.
 *
 * Plan-driven documentation creates nodes one at a time, which leaves a
 * staircase of positions that is correct but hard to read. This module computes
 * a layered left-to-right layout from the visible graph: node connections drive
 * the columns, while the hierarchy seeds sibling order and keeps parents ahead
 * of their children. A project without connections still lays out as a tidy
 * hierarchy tree.
 *
 * Canvas positions remain presentation data: hierarchy and connections are
 * never changed. Like the rest of `src/core`, this has no React or browser
 * dependencies so the layout can be reused by a future VS Code view or an
 * exported renderer.
 */

import { LEVEL_GAP, NODE_CARD_WIDTH } from './graph';
import type { FlowNode, Point, Project } from './types';

/** Height used when the canvas has not measured a node yet. */
export const DEFAULT_NODE_HEIGHT = 78;
/** Vertical breathing room between nodes in the same column. */
export const AUTO_LAYOUT_ROW_GAP = 28;
export const AUTO_LAYOUT_MARGIN = 40;
/** How many barycentre sweeps order each column to reduce edge crossings. */
const ORDER_SWEEPS = 8;
/** How many passes gently align each column with its neighbours. */
const ALIGN_SWEEPS = 4;
const ALIGN_DAMPING = 0.6;

export interface AutoLayoutOptions {
  /** Measured node heights, keyed by node id. Missing entries use the default. */
  nodeHeights?: Readonly<Record<string, number>>;
  /** Vertical gap between nodes in the same column. */
  rowGap?: number;
  /** Horizontal gap between layout columns. */
  columnGap?: number;
  /** Padding around the laid-out graph. */
  margin?: number;
}

interface DirectedEdge {
  from: string;
  to: string;
}

function finiteOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : fallback;
}

/** Sibling order matches the tree: current vertical position, then title. */
function byCanvasOrder(a: FlowNode, b: FlowNode): number {
  return (
    a.position.y - b.position.y ||
    a.title.localeCompare(b.title) ||
    a.id.localeCompare(b.id)
  );
}

/**
 * Pre-order index over the hierarchy. Siblings keep their current canvas order
 * so repeat arrangements feel stable rather than reshuffling the tree.
 */
function hierarchyOrder(
  nodes: readonly FlowNode[],
  byId: ReadonlyMap<string, FlowNode>,
): Map<string, number> {
  const children = new Map<string, FlowNode[]>();
  const roots: FlowNode[] = [];

  for (const node of nodes) {
    const parent = node.parentId ? byId.get(node.parentId) : undefined;
    if (parent && parent.id !== node.id) {
      const siblings = children.get(parent.id) ?? [];
      siblings.push(node);
      children.set(parent.id, siblings);
    } else {
      roots.push(node);
    }
  }

  for (const siblings of children.values()) siblings.sort(byCanvasOrder);
  roots.sort(byCanvasOrder);

  const order = new Map<string, number>();
  const visit = (start: FlowNode): void => {
    const stack = [start];
    while (stack.length > 0) {
      const node = stack.pop() as FlowNode;
      if (order.has(node.id)) continue;
      order.set(node.id, order.size);
      const kids = children.get(node.id) ?? [];
      for (let index = kids.length - 1; index >= 0; index -= 1) {
        stack.push(kids[index]);
      }
    }
  };

  for (const root of roots) visit(root);
  // A malformed hierarchy (for example a parent cycle) can leave nodes without
  // a reachable root. Give them a deterministic place rather than dropping them.
  const leftovers = nodes.filter((node) => !order.has(node.id)).sort(byCanvasOrder);
  for (const node of leftovers) visit(node);

  return order;
}

/**
 * Finds a cycle-free subset of the directed edges and returns a topological
 * order for it. Edges that close a cycle are ignored for ranking so damaged
 * projects still lay out instead of recursing forever.
 */
function breakCycles(
  nodeIds: readonly string[],
  adjacency: ReadonlyMap<string, string[]>,
  seedOrder: ReadonlyMap<string, number>,
): { topological: string[]; keptAdjacency: Map<string, string[]> } {
  const state = new Map<string, 0 | 1 | 2>();
  const visitedOrder = [...nodeIds].sort(
    (a, b) => (seedOrder.get(a) ?? 0) - (seedOrder.get(b) ?? 0) || a.localeCompare(b),
  );
  const finishOrder: string[] = [];
  const keptAdjacency = new Map<string, string[]>();

  for (const start of visitedOrder) {
    if ((state.get(start) ?? 0) !== 0) continue;
    state.set(start, 1);
    const stack: Array<{ id: string; next: number }> = [{ id: start, next: 0 }];
    while (stack.length > 0) {
      const frame = stack[stack.length - 1];
      const targets = adjacency.get(frame.id) ?? [];
      if (frame.next >= targets.length) {
        state.set(frame.id, 2);
        finishOrder.push(frame.id);
        stack.pop();
        continue;
      }
      const target = targets[frame.next];
      frame.next += 1;
      const targetState = state.get(target) ?? 0;
      if (targetState === 0) {
        // Tree edge: keep it and descend.
        const kept = keptAdjacency.get(frame.id) ?? [];
        kept.push(target);
        keptAdjacency.set(frame.id, kept);
        state.set(target, 1);
        stack.push({ id: target, next: 0 });
      } else if (targetState === 2) {
        // Forward or cross edge: keeps the DAG acyclic.
        const kept = keptAdjacency.get(frame.id) ?? [];
        kept.push(target);
        keptAdjacency.set(frame.id, kept);
      }
      // targetState === 1 is a back edge: drop it to break the cycle.
    }
  }

  // Reverse postorder is a topological order of the kept DAG.
  return { topological: finishOrder.reverse(), keptAdjacency };
}

/**
 * Returns new positions for every node in the project.
 *
 * Nodes are ranked by the longest path through their connections and hierarchy
 * (a node always sits to the right of anything that connects to it). Within a
 * column, barycentre sweeps order nodes so connected pairs line up and wires
 * cross as little as possible. Columns use measured heights to avoid overlap.
 */
export function computeAutoLayout(
  project: Project,
  options: AutoLayoutOptions = {},
): Record<string, Point> {
  const rowGap = finiteOr(options.rowGap, AUTO_LAYOUT_ROW_GAP);
  const columnGap = finiteOr(options.columnGap, LEVEL_GAP);
  const margin = finiteOr(options.margin, AUTO_LAYOUT_MARGIN);
  const heights = options.nodeHeights;

  const nodes = project.nodes;
  if (nodes.length === 0) return {};

  const heightOf = (node: FlowNode): number => {
    const measured = heights?.[node.id];
    return typeof measured === 'number' && Number.isFinite(measured) && measured > 0
      ? measured
      : DEFAULT_NODE_HEIGHT;
  };

  const byId = new Map(nodes.map((node) => [node.id, node]));
  const seedOrder = hierarchyOrder(nodes, byId);

  const rankEdges: DirectedEdge[] = [];
  const rankSeen = new Set<string>();
  /** Undirected adjacency used only for column ordering and alignment. */
  const neighbours = new Map<string, Set<string>>();

  const link = (a: string, b: string): void => {
    const set = neighbours.get(a) ?? new Set<string>();
    set.add(b);
    neighbours.set(a, set);
  };

  const addRankEdge = (from: string, to: string): void => {
    if (from === to || !byId.has(from) || !byId.has(to)) return;
    const key = `${from}\u0000${to}`;
    link(from, to);
    link(to, from);
    if (rankSeen.has(key)) return;
    rankSeen.add(key);
    rankEdges.push({ from, to });
  };

  // Hierarchy first: parents always sit left of their children.
  for (const node of nodes) {
    if (node.parentId && node.parentId !== node.id && byId.has(node.parentId)) {
      addRankEdge(node.parentId, node.id);
    }
  }

  // Explicit connections drive the visible clusters. "related-to" is an
  // association rather than a flow, so it only guides ordering, never rank.
  for (const connection of project.connections) {
    if (connection.projectId !== project.id) continue;
    const { source, target } = connection;
    if (!byId.has(source) || !byId.has(target) || source === target) continue;
    if (connection.type === 'related-to') {
      link(source, target);
      link(target, source);
    } else {
      addRankEdge(source, target);
    }
  }

  const adjacency = new Map<string, string[]>();
  for (const node of nodes) adjacency.set(node.id, []);
  for (const edge of rankEdges) {
    const targets = adjacency.get(edge.from) as string[];
    targets.push(edge.to);
  }
  for (const targets of adjacency.values()) {
    targets.sort(
      (a, b) => (seedOrder.get(a) ?? 0) - (seedOrder.get(b) ?? 0) || a.localeCompare(b),
    );
  }

  const { topological, keptAdjacency } = breakCycles(
    nodes.map((node) => node.id),
    adjacency,
    seedOrder,
  );

  const rank = new Map<string, number>();
  for (const node of nodes) rank.set(node.id, 0);
  for (const id of topological) {
    const current = rank.get(id) ?? 0;
    for (const target of keptAdjacency.get(id) ?? []) {
      if ((rank.get(target) ?? 0) < current + 1) rank.set(target, current + 1);
    }
  }

  const maxRank = Math.max(0, ...rank.values());
  const columns: FlowNode[][] = Array.from({ length: maxRank + 1 }, () => []);
  for (const node of nodes) {
    (columns[rank.get(node.id) ?? 0] as FlowNode[]).push(node);
  }
  for (const column of columns) {
    column.sort(
      (a, b) => (seedOrder.get(a.id) ?? 0) - (seedOrder.get(b.id) ?? 0) || byCanvasOrder(a, b),
    );
  }

  const indexInColumn = new Map<string, number>();
  const reindex = (column: FlowNode[]): void => {
    column.forEach((node, index) => indexInColumn.set(node.id, index));
  };
  for (const column of columns) reindex(column);

  const sortColumn = (column: FlowNode[], neighbourRank: number): void => {
    const keyed = column.map((node, fallbackIndex) => {
      let sum = 0;
      let count = 0;
      for (const otherId of neighbours.get(node.id) ?? []) {
        if (rank.get(otherId) !== neighbourRank) continue;
        sum += indexInColumn.get(otherId) ?? 0;
        count += 1;
      }
      const barycentre = count > 0 ? sum / count : (indexInColumn.get(node.id) ?? fallbackIndex);
      return { node, barycentre, previous: indexInColumn.get(node.id) ?? fallbackIndex };
    });
    keyed.sort(
      (a, b) =>
        Math.abs(a.barycentre - b.barycentre) > 1e-9
          ? a.barycentre - b.barycentre
          : a.previous - b.previous ||
            (seedOrder.get(a.node.id) ?? 0) - (seedOrder.get(b.node.id) ?? 0),
    );
    keyed.forEach((entry, index) => {
      column[index] = entry.node;
    });
    reindex(column);
  };

  for (let sweep = 0; sweep < ORDER_SWEEPS; sweep += 1) {
    const forward = sweep % 2 === 0;
    if (forward) {
      for (let r = 1; r < columns.length; r += 1) sortColumn(columns[r], r - 1);
    } else {
      for (let r = columns.length - 2; r >= 0; r -= 1) sortColumn(columns[r], r + 1);
    }
  }

  const positions: Record<string, Point> = {};
  const columnHeights = columns.map(
    (column) =>
      column.reduce((total, node) => total + heightOf(node), 0) +
      rowGap * Math.max(0, column.length - 1),
  );
  const tallest = columnHeights.reduce((max, height) => Math.max(max, height), 0);

  columns.forEach((column, rankIndex) => {
    const x = margin + rankIndex * (NODE_CARD_WIDTH + columnGap);
    // Centre shorter columns against the tallest one so the root sits beside
    // the middle of its descendants instead of above all of them.
    let y = margin + Math.max(0, (tallest - columnHeights[rankIndex]) / 2);
    for (const node of column) {
      positions[node.id] = { x, y };
      y += heightOf(node) + rowGap;
    }
  });

  // Gently pull each column towards the vertical centre of its neighbours so
  // wires run alongside each other rather than fanning out from the top.
  const centreY = (node: FlowNode): number =>
    (positions[node.id]?.y ?? margin) + heightOf(node) / 2;
  for (let sweep = 0; sweep < ALIGN_SWEEPS; sweep += 1) {
    const order = [...columns.keys()];
    if (sweep % 2 === 1) order.reverse();
    for (const rankIndex of order) {
      let shift = 0;
      let count = 0;
      for (const node of columns[rankIndex]) {
        let sum = 0;
        let neighbourCount = 0;
        for (const otherId of neighbours.get(node.id) ?? []) {
          const otherRank = rank.get(otherId) ?? 0;
          if (Math.abs(otherRank - rankIndex) !== 1) continue;
          const other = byId.get(otherId);
          if (!other) continue;
          sum += centreY(other);
          neighbourCount += 1;
        }
        if (neighbourCount === 0) continue;
        shift += sum / neighbourCount - centreY(node);
        count += 1;
      }
      if (count === 0) continue;
      const delta = (shift / count) * ALIGN_DAMPING;
      if (!Number.isFinite(delta) || delta === 0) continue;
      for (const node of columns[rankIndex]) {
        const position = positions[node.id];
        if (position) position.y += delta;
      }
    }
  }

  // Keep the drawing anchored at the top-left margin.
  let minY = Number.POSITIVE_INFINITY;
  for (const position of Object.values(positions)) {
    if (position.y < minY) minY = position.y;
  }
  if (Number.isFinite(minY)) {
    const offset = margin - minY;
    if (offset !== 0) {
      for (const position of Object.values(positions)) position.y += offset;
    }
  }

  return positions;
}
