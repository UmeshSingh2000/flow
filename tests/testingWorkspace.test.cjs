const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { testingCommand } = require('../src/extension/testCases.cjs');
const { androidAction } = require('../src/extension/androidTesting.cjs');

test('case results persist against the tested revision and retries are idempotent', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-case-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (cmd, data) => testingCommand(dir, 'workspace-a', cmd, data);
  const spec = { key: 'settings/open', title: 'Open settings', steps: 'Tap Settings', expected: 'Settings appears' };
  const node = write('test-upsert', spec);
  const run = { key: spec.key, revision: node.revision, device: 'emulator-5554', actual: 'Settings visible', status: 'passed', runId: 'run-1' };
  write('test-result', run);
  assert.equal(write('test-result', run).runs.length, 1);
  assert.equal(write('test-list')[0].status, 'passed');
  write('test-upsert', { ...spec, expected: 'Preferences appears' });
  assert.throws(() => write('test-result', { ...run, runId: 'run-2' }), /changed/);
  assert.equal(write('test-get', spec).runs[0].expected, spec.expected);
  assert.equal(write('test-list')[0].status, 'untested');
  assert.deepEqual(testingCommand(dir, 'workspace-b', 'test-list'), []);
});

test('Android actions target the selected serial and validate input before dispatch', async () => {
  const calls = [];
  const execute = async (file, args) => {
    assert.equal(file, 'adb');
    calls.push(args);
    return { stdout: args.includes('devices') ? 'List of devices attached\nusb123 device model:Phone\nother unauthorized' : '' };
  };
  const act = data => androidAction(data, execute);
  assert.deepEqual(await act({ action: 'devices' }), { devices: ['usb123'] });
  await act({ action: 'tap', device: 'usb123', x: 10, y: 20 });
  assert.deepEqual(calls.at(-1).slice(4), ['-s', 'usb123', 'shell', 'input', 'tap', '10', '20']);
  await assert.rejects(act({ action: 'tap', device: 'other', x: 10, y: 20 }), /authorized/);
  await assert.rejects(act({ action: 'text', device: 'usb123', text: 'a;b' }), /Unsupported/);
});

test('manual edit preserves the run history and deletion checks the confirmed revision and run count', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-edit-case-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (cmd, data) => testingCommand(dir, 'workspace', cmd, data);
  const spec = { key: 'settings', title: 'Settings', steps: 'Open settings', expected: 'Settings' };
  write('test-upsert', spec);
  write('test-result', { key: spec.key, revision: 1, runId: 'first', device: 'local', status: 'passed', actual: 'Settings' });
  const edited = write('test-upsert', { ...spec, revision: 1, expected: 'Preferences' });
  assert.equal(edited.revision, 2);
  assert.equal(edited.runs[0].expected, 'Settings');
  assert.throws(() => write('test-upsert', { ...spec, revision: 1 }), /changed/);
  assert.throws(() => write('test-delete', { key: spec.key, revision: 2, runCount: 0 }), /changed/);
  write('test-delete', { key: spec.key, revision: 2, runCount: 1 });
  assert.deepEqual(write('test-list'), []);
  assert.throws(() => write('test-upsert', { ...spec, revision: 2 }), /changed/);
});

test('Android setup survives older clients, supports clearing fields, and is captured per run', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-android-case-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (command, data) => testingCommand(dir, 'workspace', command, data);
  const spec = { key: 'home', title: 'Home', steps: 'Launch', expected: 'Home appears' };
  write('test-upsert', spec);
  const android = { packageName: 'com.example.app', build: 'debug' };
  const node = write('test-upsert', { ...spec, android });
  assert.equal(write('test-upsert', spec).revision, node.revision);
  write('test-result', { key: spec.key, revision: node.revision, runId: 'one', device: 'local', status: 'passed', actual: 'Home' });
  const edited = write('test-upsert', { ...spec, android: { build: '' } });
  assert.deepEqual(edited.android, { packageName: android.packageName });
  assert.deepEqual(edited.runs[0].android, android);
});

test('copied prompts target the saved revision and use case-specific guidance', t => {
  const { buildRunPrompt } = require('../src/extension/testCases.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-copy-case-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const spec = { key: 'settings', title: 'Settings', steps: 'Tap Settings', expected: 'Preferences heading' };
  const save = patch => testingCommand(dir, 'workspace', 'test-upsert', { ...spec, ...patch });
  const node = save({ runPrompt: 'Check the Preferences heading after tapping Settings.' });
  assert.equal(save({}).revision, node.revision);
  const persisted = testingCommand(dir, 'workspace', 'test-get', { key: spec.key });
  const copied = buildRunPrompt(persisted);
  for (const part of [node.runPrompt, '"settings"', 'revision 1', 'flow_record_test_result', 'Never commit or push']) {
    assert.ok(copied.includes(part));
  }
  assert.ok(!buildRunPrompt(save({ expected: 'Profile' })).includes('Preferences heading'));
  assert.match(buildRunPrompt({ ...node, runPrompt: undefined }), /Verify “Settings”/);
});
