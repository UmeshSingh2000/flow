const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { sourceHashes } = require('../src/extension/sourceHashes.cjs');
const { createProject, reviewStatus, duplicateNode, buildBackup, validateBackup } = require('../.test-build/core.cjs');

test('saved file edits, reversions, missing paths and workspace boundaries', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'flow-freshness-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const file = path.join(root, 'auth.ts');
  const files = ['auth.ts', 'absent', '../outside'];
  if (process.platform !== 'win32') {
    await fs.symlink(__filename, path.join(root, 'outside-link'));
    files.push('outside-link');
  }
  await fs.writeFile(file, 'original');
  const initial = new Map(await sourceHashes(root, files));
  assert.match(initial.get('auth.ts'), /^[0-9a-f]{64}$/);
  assert.equal(initial.get('absent'), 'missing');
  assert.equal(initial.get('../outside'), 'unavailable');
  if (files.includes('outside-link')) assert.equal(initial.get('outside-link'), 'unavailable');
  await fs.writeFile(file, 'updated');
  const changed = new Map(await sourceHashes(root, files));
  assert.notEqual(changed.get('auth.ts'), initial.get('auth.ts'));
  await fs.writeFile(file, 'original');
  assert.deepEqual(new Map(await sourceHashes(root, files)), initial);
});

test('review follows file content and linked paths and survives backup import', () => {
  const project = createProject('Review');
  const node = project.nodes[0];
  node.provenance = { tool: 'flow', at: node.createdAt, sourceFiles: ['auth.ts'] };
  const hash = 'a'.repeat(64);
  const scan = { projectId: project.id, hashes: new Map([['auth.ts', hash]]) };
  assert.equal(reviewStatus(node, scan), 'No baseline');
  const legacy = validateBackup({ ...buildBackup([project]), version: 4 });
  assert.equal(reviewStatus(legacy.projects[0].nodes[0], scan), 'No baseline');
  node.sourceBaseline = { 'auth.ts': hash };
  const backup = buildBackup([project]);
  const restored = validateBackup(JSON.parse(JSON.stringify(backup))).projects[0].nodes[0];
  assert.equal(reviewStatus(restored, scan), 'Up to date');
  assert.equal(duplicateNode(project, node.id).node.sourceBaseline, undefined);
  scan.hashes.set('auth.ts', 'b'.repeat(64));
  assert.equal(reviewStatus(restored, scan), 'Needs review');
  scan.hashes.set('auth.ts', 'missing');
  assert.equal(reviewStatus(restored, scan), 'Missing source');
  restored.provenance.sourceFiles = ['renamed.ts'];
  scan.hashes.set('renamed.ts', hash);
  assert.equal(reviewStatus(restored, scan), 'Needs review');
  assert.equal(reviewStatus(restored, { ...scan, projectId: 'other' }), '');
  node.sourceBaseline['auth.ts'] = 'invalid';
  assert.equal(validateBackup(backup).ok, false);
});
