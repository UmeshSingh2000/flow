'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { matchNode, buildTreeRows, buildRows, searchRows } = require('../.test-build/core.cjs');

test('project search keeps tree ancestors and uses the same matches in document views', () => {
  const root = { id: 'root', parentId: null, type: 'project', title: 'Checkout', details: {}, position: { x: 0, y: 0 } };
  const page = { ...root, id: 'node_456', parentId: 'root', type: 'feature', title: 'Payments',
    description: 'Declined cards', externalKey: 'billing/charges', details: { purpose: 'Collect money' },
    markdown: 'Background. '.repeat(30) + 'Call retryPayment after a timeout.',
    provenance: { sourceFiles: ['src/handlers/retry.ts'] } };
  const project = { nodes: [root, page], connections: [] };
  for (const [term, field] of [['RETRYPAYMENT', 'Markdown'], [' handlers/retry ', 'File'], ['456','ID'],
    ['billing/', 'Key'], ['money', 'Purpose'], ['payments','Title'], ['Declined', 'Description'], ['feature', 'Type']]) {
    const match = matchNode(page, term);
    assert.equal(match.field, field);
    assert.ok(match.excerpt.toLowerCase().includes(term.trim().toLowerCase()));
    assert.ok(match.excerpt.length < 120);
    const tree = buildTreeRows(project, term, { root: false });
    assert.deepEqual(tree.map(row => row.node.id), ['root', 'node_456']);
    assert.equal(tree[0].snippet, undefined);
    const rows = searchRows(buildRows(project), term);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].snippet, tree[1].snippet);
  }
  assert.equal(searchRows(buildRows(project), '  ').length, 2);
  assert.deepEqual(searchRows(buildRows(project), 'something else'), []);
});
