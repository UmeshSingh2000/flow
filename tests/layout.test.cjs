'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  applyPlan,
  computeAutoLayout,
  createProject,
} = require('../.test-build/core.cjs');

const DEFAULT_HEIGHT = 78;
const ROW_GAP = 28;

function buildTree() {
  const result = applyPlan(createProject('Layout'), {
    ops: [
      { op: 'upsert-node', key: 'module/a', type: 'module', title: 'A', parent: '@root' },
      { op: 'upsert-node', key: 'module/a/b', type: 'feature', title: 'B', parent: 'module/a' },
      { op: 'upsert-node', key: 'module/a/c', type: 'feature', title: 'C', parent: 'module/a' },
      {
        op: 'upsert-node',
        key: 'module/a/b/deep',
        type: 'sub-feature',
        title: 'Deep',
        parent: 'module/a/b',
      },
    ],
  });
  assert.equal(result.ok, true, result.errors.join('\n'));
  return result.project;
}

/** A flat hierarchy (every node under the project root) is the reported shape. */
function buildFlat(keys = ['a', 'b', 'c', 'd']) {
  const result = applyPlan(createProject('Flat'), {
    ops: keys.map((key) => ({
      op: 'upsert-node',
      key,
      type: 'module',
      title: key.toUpperCase(),
      parent: '@root',
    })),
  });
  assert.equal(result.ok, true, result.errors.join('\n'));
  return result.project;
}

function byKey(project, key) {
  return project.nodes.find((node) => node.externalKey === key);
}

function connect(project, fromKey, toKey, type = 'depends-on') {
  const source = byKey(project, fromKey);
  const target = byKey(project, toKey);
  assert.ok(source && target, `missing ${fromKey} or ${toKey}`);
  const timestamp = '2026-01-01T00:00:00.000Z';
  return {
    ...project,
    connections: [
      ...project.connections,
      {
        id: `c_${source.id}_${target.id}`,
        projectId: project.id,
        source: source.id,
        target: target.id,
        type,
        label: '',
        createdAt: timestamp,
        updatedAt: timestamp,
      },
    ],
  };
}

function columnOf(positions, node) {
  return positions[node.id].x;
}

test('places every node in hierarchy columns without overlap', () => {
  const project = buildTree();
  const positions = computeAutoLayout(project);

  assert.equal(Object.keys(positions).length, project.nodes.length);

  const root = project.nodes.find((node) => node.parentId === null);
  const a = byKey(project, 'module/a');
  const b = byKey(project, 'module/a/b');
  const c = byKey(project, 'module/a/c');
  const deep = byKey(project, 'module/a/b/deep');

  assert.ok(positions[root.id].x < positions[a.id].x);
  assert.ok(positions[a.id].x < positions[b.id].x);
  assert.ok(positions[b.id].x < positions[deep.id].x);
  assert.equal(positions[b.id].x, positions[c.id].x);

  for (const node of project.nodes) {
    const position = positions[node.id];
    assert.equal(Number.isFinite(position.x), true);
    assert.equal(Number.isFinite(position.y), true);
  }

  // Sibling subtrees keep a readable vertical gap with default heights.
  assert.ok(Math.abs(positions[b.id].y - positions[c.id].y) >= DEFAULT_HEIGHT);
});

test('uses measured heights to space taller cards in one column', () => {
  const project = buildFlat(['a', 'b']);
  const a = byKey(project, 'a');
  const b = byKey(project, 'b');

  const positions = computeAutoLayout(project, {
    rowGap: 24,
    nodeHeights: { [a.id]: 200, [b.id]: 80 },
  });

  // Both are direct children of the root, so the taller card must push the next
  // one down by its full height plus the gap.
  assert.equal(positions[a.id].x, positions[b.id].x);
  const gap = Math.abs(positions[a.id].y - positions[b.id].y);
  assert.ok(gap >= 200 + 24, `expected at least 224px, received ${gap}`);
});

test('a flat hierarchy follows connections into multiple columns', () => {
  // Reproduces the reported bug: every node is a child of the root, so a
  // hierarchy-only layout lines all four up in a single column.
  let project = buildFlat();
  project = connect(project, 'a', 'b');
  project = connect(project, 'b', 'c');
  project = connect(project, 'c', 'd');

  const positions = computeAutoLayout(project);
  const xs = ['a', 'b', 'c', 'd'].map((key) => columnOf(positions, byKey(project, key)));

  assert.equal(new Set(xs).size, 4, `expected four columns, received ${xs.join(', ')}`);
  assert.ok(xs[0] < xs[1] && xs[1] < xs[2] && xs[2] < xs[3]);

  // A dependency chain reads left to right, and the columns do not overlap.
  for (let index = 1; index < xs.length; index += 1) {
    assert.ok(xs[index] > xs[index - 1]);
  }
});

test('a cross-branch connection moves only the connected target forward', () => {
  const project = connect(buildFlat(), 'a', 'c');
  const a = byKey(project, 'a');
  const b = byKey(project, 'b');
  const c = byKey(project, 'c');
  const d = byKey(project, 'd');

  const positions = computeAutoLayout(project);
  assert.ok(positions[a.id].x < positions[c.id].x);
  // Unconnected siblings of the source share its first column.
  assert.equal(positions[a.id].x, positions[b.id].x);
  assert.equal(positions[a.id].x, positions[d.id].x);
});

test('related-to links order nodes but do not create layers', () => {
  let project = buildFlat();
  project = connect(project, 'a', 'b', 'related-to');
  project = connect(project, 'b', 'c', 'related-to');
  project = connect(project, 'c', 'd', 'related-to');

  const positions = computeAutoLayout(project);
  const xs = ['a', 'b', 'c', 'd'].map((key) => columnOf(positions, byKey(project, key)));
  assert.equal(new Set(xs).size, 1);
});

test('is deterministic, tolerates cycles, and keeps orphaned nodes visible', () => {
  let cyclic = buildFlat();
  cyclic = connect(cyclic, 'a', 'b');
  cyclic = connect(cyclic, 'b', 'c');
  cyclic = connect(cyclic, 'c', 'a');

  const first = computeAutoLayout(cyclic);
  const second = computeAutoLayout(cyclic);
  assert.deepEqual(first, second);
  for (const node of cyclic.nodes) {
    assert.equal(Number.isFinite(first[node.id].x), true);
    assert.equal(Number.isFinite(first[node.id].y), true);
  }

  const damaged = {
    ...buildTree(),
  };
  damaged.nodes = damaged.nodes.map((node) =>
    node.externalKey === 'module/a/c' ? { ...node, parentId: 'n_missing' } : node,
  );
  const positions = computeAutoLayout(damaged);
  const c = byKey(damaged, 'module/a/c');
  assert.ok(positions[c.id]);
  assert.equal(Number.isFinite(positions[c.id].y), true);
});

test('keeps nodes in the same column from overlapping', () => {
  const project = buildFlat();
  const heights = Object.fromEntries(
    project.nodes.map((node, index) => [node.id, 60 + index * 25]),
  );
  const positions = computeAutoLayout(project, { nodeHeights: heights });

  const columns = new Map();
  for (const node of project.nodes) {
    const x = positions[node.id].x;
    const list = columns.get(x) ?? [];
    list.push(node);
    columns.set(x, list);
  }

  for (const list of columns.values()) {
    list.sort((a, b) => positions[a.id].y - positions[b.id].y);
    for (let index = 1; index < list.length; index += 1) {
      const previous = list[index - 1];
      const gap = positions[list[index].id].y - positions[previous.id].y;
      assert.ok(
        gap >= heights[previous.id] + ROW_GAP - 1e-6,
        `nodes overlap: ${gap}px`,
      );
    }
  }
});
