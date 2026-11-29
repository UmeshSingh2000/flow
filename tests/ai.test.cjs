'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  AiUsageError,
  aiUsageMeters,
  applyPlan,
  AVAILABLE_AI_MODELS,
  buildNodeContext,
  createProject,
  DEFAULT_AI_MODEL,
  DEFAULT_AI_MODEL_ID,
  filterAiModels,
  findAiModel,
  isAvailableAiModel,
  MAX_CONTEXT_CHARS,
  nodeTitlePath,
  normalizeAiSettings,
  parseAiUsage,
  parseStoredAiSettings,
  usageFromResponse,
} = require('../.test-build/core.cjs');

function buildProject() {
  const result = applyPlan(createProject('Shop'), {
    ops: [
      {
        op: 'upsert-node',
        key: 'auth',
        type: 'module',
        title: 'Auth',
        parent: '@root',
        description: 'Handles sign-in',
        details: { purpose: 'Verify users', behavior: 'Issues sessions' },
        markdown: '## Notes\nUses **JWT** tokens.',
      },
      { op: 'upsert-node', key: 'login', type: 'feature', title: 'Login', parent: 'auth' },
      { op: 'upsert-node', key: 'db', type: 'module', title: 'Database', parent: '@root' },
      {
        op: 'connect',
        source: 'login',
        target: 'db',
        type: 'depends-on',
      },
    ],
  });
  assert.equal(result.ok, true, result.errors.join('\n'));
  return result.project;
}

function idOf(project, key) {
  return project.nodes.find((node) => node.externalKey === key).id;
}

test('context includes the node, its path, details, children, and connections', () => {
  const project = buildProject();
  const text = buildNodeContext(project, idOf(project, 'auth'));

  assert.match(text, /^Project: Shop/m);
  assert.match(text, /^Location: Shop > Auth$/m);
  assert.match(text, /^Title: Auth$/m);
  assert.match(text, /^Description: Handles sign-in$/m);
  assert.match(text, /^Purpose: Verify users$/m);
  assert.match(text, /^Child nodes: Login$/m);
  assert.match(text, /Uses \*\*JWT\*\* tokens\./);
});

test('context lists incoming and outgoing connections with direction', () => {
  const project = buildProject();
  const login = buildNodeContext(project, idOf(project, 'login'));
  const db = buildNodeContext(project, idOf(project, 'db'));

  assert.match(login, /^Connection: Depends on → Database$/m);
  assert.match(db, /^Connection: Login → Depends on$/m);
});

test('context never includes nodes outside the selected node and its links', () => {
  const project = buildProject();
  const text = buildNodeContext(project, idOf(project, 'db'));
  assert.doesNotMatch(text, /Handles sign-in/);
  assert.doesNotMatch(text, /Issues sessions/);
});

test('context is capped and says so when truncated', () => {
  const project = buildProject();
  const auth = project.nodes.find((node) => node.externalKey === 'auth');
  const huge = {
    ...project,
    nodes: project.nodes.map((node) =>
      node.id === auth.id ? { ...node, markdown: 'x'.repeat(MAX_CONTEXT_CHARS * 2) } : node,
    ),
  };
  const text = buildNodeContext(huge, auth.id);
  assert.ok(text.length <= MAX_CONTEXT_CHARS);
  assert.match(text, /Context truncated/);
});

test('unknown node ids are rejected with a clear error', () => {
  const project = buildProject();
  assert.throws(() => buildNodeContext(project, 'n_missing'), /no longer exists/);
});

test('node path follows parent links and survives a cycle', () => {
  const project = buildProject();
  const login = project.nodes.find((node) => node.externalKey === 'login');
  assert.deepEqual(nodeTitlePath(project, login), ['Shop', 'Auth', 'Login']);

  const cyclic = {
    ...project,
    nodes: project.nodes.map((node) =>
      node.externalKey === 'auth' ? { ...node, parentId: login.id } : node,
    ),
  };
  const path = nodeTitlePath(cyclic, login);
  assert.ok(path.length >= 1 && path.length <= 3);
});

test('AI settings trim input and fall back to the default model', () => {
  const result = normalizeAiSettings({ apiKey: '  thk_live_abcdef12  ', model: '  ' });
  assert.deepEqual(result, {
    ok: true,
    value: { apiKey: 'thk_live_abcdef12', model: DEFAULT_AI_MODEL },
  });
});

test('AI settings reject malformed keys and model names', () => {
  assert.equal(normalizeAiSettings({ apiKey: 'short', model: 'm' }).ok, false);
  assert.equal(normalizeAiSettings({ apiKey: 'thk_live_has space', model: 'm' }).ok, false);
  assert.equal(normalizeAiSettings({ apiKey: 'thk_live_abcdef12', model: 'two words' }).ok, false);
});

test('an empty key is allowed so a user can save only the model', () => {
  const result = normalizeAiSettings({ apiKey: '', model: DEFAULT_AI_MODEL });
  assert.equal(result.ok, true);
  assert.equal(result.value.apiKey, '');
});

test('stored settings that are malformed fall back to the empty default', () => {
  assert.deepEqual(parseStoredAiSettings(null), { apiKey: '', model: DEFAULT_AI_MODEL });
  assert.deepEqual(parseStoredAiSettings('oops'), { apiKey: '', model: DEFAULT_AI_MODEL });
  assert.deepEqual(parseStoredAiSettings({ apiKey: 42 }), { apiKey: '', model: DEFAULT_AI_MODEL });
});

test('the curated catalog contains exactly the 10 allowed models', () => {
  assert.equal(AVAILABLE_AI_MODELS.length, 10);
  const ids = AVAILABLE_AI_MODELS.map((model) => model.id);
  for (const id of [
    'gpt-6-luna',
    'muse-ember',
    'glm-5.3-flash',
    'claude-haiku-5.5',
    'deepseek-v4.1-flash-1017',
    'deepseek-v4.1-flash-1017-fast',
    'qwen3.8-flash',
    'minimax-m3.1-flash',
    'mimo-v2.6-flash:free',
    'deepseek-v4.1-flash:free',
  ]) {
    assert.ok(ids.includes(id), `missing ${id}`);
  }
  assert.ok(isAvailableAiModel(DEFAULT_AI_MODEL_ID));
  assert.equal(findAiModel('deepseek-v4.1-flash-1017').label, 'DeepSeek V4.1 Flash 1017');
  assert.equal(findAiModel('nope'), undefined);
});

test('model filter matches labels and ids, prefix first', () => {
  assert.deepEqual(
    filterAiModels('deep').map((model) => model.id),
    ['deepseek-v4.1-flash-1017', 'deepseek-v4.1-flash-1017-fast', 'deepseek-v4.1-flash:free'],
  );
  assert.deepEqual(filterAiModels('mimo').map((model) => model.id), ['mimo-v2.6-flash:free']);
  assert.deepEqual(filterAiModels('agent pass'), []);
  assert.equal(filterAiModels('').length, 10);
  assert.deepEqual(filterAiModels('zzz'), []);
});

test('only catalog models can be saved', () => {
  assert.equal(
    normalizeAiSettings({ apiKey: 'thk_live_abcdef12', model: 'qwen3.7-max' }).ok,
    false,
  );
  const valid = normalizeAiSettings({
    apiKey: 'thk_live_abcdef12',
    model: 'deepseek-v4.1-flash-1017',
  });
  assert.equal(valid.ok, true);
});

test('an old saved model is migrated to the default without losing the key', () => {
  const stored = parseStoredAiSettings({
    apiKey: 'thk_live_abcdef12',
    model: 'qwen3.7-max',
  });
  assert.deepEqual(stored, { apiKey: 'thk_live_abcdef12', model: DEFAULT_AI_MODEL });
});

test('usage parsing reads plan and free allowances from the API response', () => {
  const usage = parseAiUsage({
    plan_name: 'Office Pass',
    on_plan: true,
    plan_used_pct: 37,
    plan_exhausted: false,
    used_pct: 12,
    exhausted: false,
    activated: true,
    period_started_at: '2026-11-05T09:12:44.512+00:00',
    period_ends_at: '2026-11-12T09:12:44.512+00:00',
    reset_at: '2026-11-12T09:12:44.512+00:00',
    models: ['deepseek-v4.1-flash:free', 'mimo-v2.6-flash:free'],
    models_enabled: true,
  });

  assert.equal(usage.planName, 'Office Pass');
  assert.equal(usage.resetAt, '2026-11-12T09:12:44.512+00:00');
  assert.deepEqual(usage.models, ['deepseek-v4.1-flash:free', 'mimo-v2.6-flash:free']);
  assert.deepEqual(aiUsageMeters(usage), [
    { id: 'plan', label: 'Office Pass', usedPercent: 37, remainingPercent: 63, exhausted: false },
    { id: 'free', label: 'Free allowance', usedPercent: 12, remainingPercent: 88, exhausted: false },
  ]);
});

test('a free account shows only the free allowance meter', () => {
  const usage = parseAiUsage({ used_pct: 25, exhausted: false, on_plan: false });
  assert.equal(usage.planName, null);
  assert.equal(usage.activated, null);
  assert.equal(usage.resetAt, null);
  assert.deepEqual(aiUsageMeters(usage), [
    { id: 'free', label: 'Free allowance', usedPercent: 25, remainingPercent: 75, exhausted: false },
  ]);
});

test('an exhausted allowance reports no remaining capacity', () => {
  const free = parseAiUsage({ used_pct: 80, exhausted: true });
  assert.deepEqual(aiUsageMeters(free), [
    { id: 'free', label: 'Free allowance', usedPercent: 80, remainingPercent: 0, exhausted: true },
  ]);

  const plan = parseAiUsage({
    used_pct: 10,
    exhausted: false,
    on_plan: true,
    plan_used_pct: 100,
    plan_exhausted: true,
  });
  assert.deepEqual(aiUsageMeters(plan), [
    { id: 'plan', label: 'Plan', usedPercent: 100, remainingPercent: 0, exhausted: true },
    { id: 'free', label: 'Free allowance', usedPercent: 10, remainingPercent: 90, exhausted: false },
  ]);
});

test('usage parsing tolerates optional fields and ignores malformed ones', () => {
  const usage = parseAiUsage({
    used_pct: 5,
    exhausted: false,
    reset_at: 'not-a-date',
    models: ['ok', 42, ''],
    models_enabled: false,
    plan_used_pct: 200,
  });
  assert.equal(usage.resetAt, null);
  assert.deepEqual(usage.models, ['ok']);
  assert.equal(usage.modelsEnabled, false);
  assert.equal(usage.planUsedPercent, null);
});

test('usage parsing rejects response bodies without valid required fields', () => {
  for (const body of [
    null,
    'oops',
    [],
    {},
    { used_pct: 20 },
    { used_pct: -1, exhausted: false },
    { used_pct: 101, exhausted: false },
    { used_pct: '20', exhausted: false },
    { used_pct: 20, exhausted: 'no' },
  ]) {
    assert.throws(() => parseAiUsage(body), AiUsageError, JSON.stringify(body));
  }
});

test('usage response mapping explains auth, verification, and lookup failures', () => {
  assert.throws(() => usageFromResponse(401, { error: 'unauthorized' }), /rejected the API key/);
  assert.throws(
    () => usageFromResponse(403, { error: 'email_verification_required' }),
    /email verified/,
  );
  assert.throws(() => usageFromResponse(500, { error: 'lookup_failed' }), /Try again shortly/);
  assert.throws(() => usageFromResponse(429, {}), /\(429\)/);
  assert.throws(() => usageFromResponse(200, { used_pct: 1 }), /unexpected usage response/);
});

test('usage response mapping returns the snapshot for a successful response', () => {
  const usage = usageFromResponse(200, { used_pct: 30, exhausted: false });
  assert.deepEqual(aiUsageMeters(usage), [
    { id: 'free', label: 'Free allowance', usedPercent: 30, remainingPercent: 70, exhausted: false },
  ]);
});
