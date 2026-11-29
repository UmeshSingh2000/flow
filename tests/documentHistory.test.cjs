const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { createDocumentHistory, historyDirectory } = require('../src/extension/documentHistory.cjs');

test('local history orders saves, skips duplicate snapshots, and recovers deleted docs', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'flow-history-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const save = createDocumentHistory(root);
  const id = '../imported';
  const snapshot = name => ({ format: 'flow-backup', version: 5, projects: [{ id, name }] });
  const first = snapshot('First');
  const next = snapshot('Changed');
  await Promise.all([save(id, first, true), save(id, next), save(id, next), save(id, first, true), save(id, null)]);
  const repo = path.join(historyDirectory(root, id), '.git');
  const git = (...args) => execFileSync('git', ['--git-dir', repo, ...args], { encoding: 'utf8' }).trim();
  assert.equal(git('rev-list', '--count', 'HEAD'), '3');
  assert.equal(git('ls-tree', 'HEAD'), '');
  assert.deepEqual(JSON.parse(git('show', 'HEAD~1:project.json')), next);
  assert.deepEqual(JSON.parse(git('show', 'HEAD~2:project.json')), first);
  assert.equal(git('remote'), '');
});
