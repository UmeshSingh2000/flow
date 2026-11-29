'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  QUICK_ACCESS_VERSION,
  buildIndex,
  buildNodeMap,
  fileKey,
  findNodesForFile,
  generateClaudePrompt,
  normalizeIndex,
  normalizeRelativePath,
} = require('../src/extension/quickAccess.cjs');

function payload() {
  return {
    version: QUICK_ACCESS_VERSION,
    projectId: 'p_auth',
    projectName: 'Shop',
    updatedAt: '2026-11-29T10:00:00.000Z',
    nodes: [
      {
        id: 'n_login',
        title: 'Login',
        description: 'Signs users in',
        markdown: '## Login\n\nUses **JWT** tokens.',
        details: { purpose: 'Verify users', behavior: 'Issues a session' },
        sourceFiles: ['src/auth/login.ts', './src/auth/session.ts'],
      },
      {
        id: 'n_session',
        title: 'Session',
        markdown: 'Session storage.',
        sourceFiles: ['src/auth/session.ts', 'src/auth/../secret.ts'],
      },
      {
        id: 'n_undocumented',
        title: 'No files',
        markdown: 'Not reachable from the editor.',
        sourceFiles: [],
      },
      {
        id: 'n_absolute',
        title: 'Outside',
        markdown: 'Should be rejected.',
        sourceFiles: ['/etc/passwd', 'C:\\temp\\file.ts'],
      },
    ],
  };
}

test('normalizes workspace-relative paths and rejects unsafe ones', () => {
  assert.equal(normalizeRelativePath('./src\\auth\\login.ts'), 'src/auth/login.ts');
  assert.equal(normalizeRelativePath('src//auth/./login.ts'), 'src/auth/login.ts');
  assert.equal(normalizeRelativePath('src/features/auth.ts'), 'src/features/auth.ts');
  assert.equal(normalizeRelativePath('  src/a.ts  '), 'src/a.ts');

  for (const value of [
    '../secret.ts',
    'src/../../secret.ts',
    '/etc/passwd',
    'C:\\repo\\a.ts',
    'file:///etc/passwd',
    'src/\u0000bad.ts',
    '',
    '.',
    42,
  ]) {
    assert.equal(normalizeRelativePath(value), null, String(value));
  }
});

test('path keys follow the platform case rules', () => {
  assert.equal(fileKey('src/Auth/Login.ts', 'linux'), 'src/Auth/Login.ts');
  assert.equal(fileKey('src/Auth/Login.ts', 'win32'), 'src/auth/login.ts');
  assert.equal(fileKey('src/Auth/Login.ts', 'darwin'), 'src/auth/login.ts');
});

test('builds a reverse file map from nodes with valid provenance', () => {
  const index = buildIndex(payload(), { platform: 'linux' });
  assert.ok(index);
  assert.equal(index.projectId, 'p_auth');
  assert.equal(index.projectName, 'Shop');
  assert.deepEqual(index.nodes.map((node) => node.id), ['n_login', 'n_session']);
  assert.deepEqual(index.files['src/auth/login.ts'], ['n_login']);
  assert.deepEqual(index.files['src/auth/session.ts'], ['n_login', 'n_session']);
  assert.equal(index.files['/etc/passwd'], undefined);
  assert.equal(index.files['C:/temp/file.ts'], undefined);
});

test('builds case-insensitive keys on Windows and macOS', () => {
  const windows = buildIndex(payload(), { platform: 'win32' });
  assert.deepEqual(windows.files['src/auth/login.ts'], ['n_login']);
  assert.ok(windows.files['src/auth/session.ts']);
  assert.equal(windows.files['src/auth/Login.ts'], undefined);

  const linux = buildIndex(payload(), { platform: 'linux' });
  assert.deepEqual(linux.files['src/auth/login.ts'], ['n_login']);
  assert.equal(linux.files['src/auth/Login.ts'], undefined);
});

test('rejects missing or mismatched index payloads', () => {
  assert.equal(buildIndex(null), null);
  assert.equal(buildIndex({ version: 99, projectId: 'p', nodes: [] }), null);
  assert.equal(buildIndex({ version: QUICK_ACCESS_VERSION, projectId: '', nodes: [] }), null);
  assert.equal(
    buildIndex({ version: QUICK_ACCESS_VERSION, projectId: 'p'.repeat(101), nodes: [] }),
    null,
  );
  assert.equal(
    buildIndex({ version: QUICK_ACCESS_VERSION, projectId: 'p_auth', nodes: 'nope' }).nodes.length,
    0,
  );
});

test('findNodesForFile matches by path and preserves node order', () => {
  const index = buildIndex(payload(), { platform: 'linux' });
  const nodes = buildNodeMap(index);

  assert.deepEqual(
    findNodesForFile(index, 'src/auth/session.ts', 'linux', nodes).map((node) => node.id),
    ['n_login', 'n_session'],
  );
  assert.deepEqual(
    findNodesForFile(index, './src/auth/login.ts', 'linux', nodes).map((node) => node.id),
    ['n_login'],
  );
  assert.deepEqual(findNodesForFile(index, 'SRC/AUTH/LOGIN.TS', 'linux', nodes), []);
  assert.deepEqual(
    findNodesForFile(index, 'SRC/AUTH/LOGIN.TS', 'win32', nodes).map((node) => node.id),
    ['n_login'],
  );
  assert.deepEqual(findNodesForFile(index, '/etc/passwd', 'linux', nodes), []);
});

test('normalizeIndex rebuilds a tampered or stale file map', () => {
  const stored = buildIndex(payload(), { platform: 'linux' });
  const tampered = {
    ...stored,
    files: { 'src/evil.ts': ['missing'] },
  };
  const restored = normalizeIndex(tampered, { platform: 'linux' });
  assert.equal(restored.files['src/evil.ts'], undefined);
  assert.deepEqual(restored.files['src/auth/login.ts'], ['n_login']);
  assert.deepEqual(restored.nodes.map((node) => node.id), ['n_login', 'n_session']);
});

test('generates a complete Claude Code prompt from the node documentation', () => {
  const index = buildIndex(payload(), { platform: 'linux' });
  const node = index.nodes.find((candidate) => candidate.id === 'n_login');
  const prompt = generateClaudePrompt({
    projectName: index.projectName,
    node,
    activeFile: 'src/auth/login.ts',
  });

  assert.match(prompt, /^I am working on a codebase/);
  assert.match(prompt, /PROJECT:\nShop/);
  assert.match(prompt, /FEATURE:\nLogin/);
  assert.match(prompt, /FLOW DOCUMENTATION:\n## Login\n\nUses \*\*JWT\*\* tokens\./);
  assert.match(prompt, /ADDITIONAL NODE NOTES:\nSummary:\nSigns users in/);
  assert.match(prompt, /Purpose: Verify users/);
  assert.match(prompt, /Main behavior: Issues a session/);
  assert.match(prompt, /RELATED SOURCE FILES:\n- src\/auth\/login\.ts\n- src\/auth\/session\.ts/);
  assert.match(prompt, /CURRENTLY OPEN FILE:\nsrc\/auth\/login\.ts/);
  assert.match(prompt, /Inspect the actual source code in the repository/);
  assert.match(prompt, /Do not modify any source files\./);
  assert.doesNotMatch(prompt, /\[Insert the complete Markdown documentation/);
});

test('prompt generation falls back to description when Markdown is empty', () => {
  const node = {
    id: 'n_1',
    title: 'Session',
    description: 'Keeps users signed in.',
    markdown: '',
    details: {},
    sourceFiles: ['src/session.ts'],
  };
  const prompt = generateClaudePrompt({
    projectName: 'Shop',
    node,
    activeFile: 'src/session.ts',
  });
  assert.match(prompt, /No Markdown documentation is recorded/);
  assert.match(prompt, /Summary:\nKeeps users signed in\./);
});

test('prompt generation refuses nodes without documentation or a bad file', () => {
  const empty = {
    id: 'n_1',
    title: 'Empty',
    description: '',
    markdown: '',
    details: {},
    sourceFiles: ['src/a.ts'],
  };
  assert.throws(
    () => generateClaudePrompt({ projectName: '', node: empty, activeFile: 'src/a.ts' }),
    /no documentation text/,
  );
  assert.throws(
    () =>
      generateClaudePrompt({
        projectName: '',
        node: { ...empty, description: 'Something' },
        activeFile: '../outside.ts',
      }),
    /outside the workspace/,
  );
});
