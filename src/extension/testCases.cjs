'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { writeJsonAtomic } = require('./protocol.cjs');

const androidFields = require('./androidCaseFields.json');

function mergeAndroid(previous = {}, changes = {}) {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes))
    throw new Error('Invalid Android configuration.');
  const next = { ...previous };
  for (const [key, value] of Object.entries(changes)) {
    if (!Object.hasOwn(androidFields, key) || typeof value !== 'string' || value.length > 4000)
      throw new Error('Invalid Android test field: ' + key);
    if (value.trim()) next[key] = value.trim();
    else delete next[key];
  }
  return next;
}

function field(value, label, max = 32000) {
  if (typeof value !== 'string' || !value.trim() || value.length > max)
    throw new Error('Invalid or missing ' + label);
  return value.trim();
}

function testingCommand(root, workspaceKey, command, data = {}) {
  if (!workspaceKey) throw new Error('Open a workspace folder to use Testing.');
  const dir = path.join(root, 'testing', workspaceKey);
  const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
  if (command === 'test-list') {
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter(name => name.endsWith('.json')).map(name => {
      const { key, title, revision, runs } = read(path.join(dir, name));
      return { key, title, revision, status: runs.at(-1)?.revision === revision ? runs.at(-1).status : 'untested' };
    }).sort((a, b) => a.title.localeCompare(b.title));
  }
  const key = field(data.key, 'case key', 160);
  const file = path.join(dir, createHash('sha256').update(key).digest('hex') + '.json');
  let node = fs.existsSync(file) ? read(file) : null;
  if (command === 'test-delete') {
    if (!node) return null;
    if (node.revision !== data.revision || node.runs.length !== data.runCount)
      throw new Error('This case has changed. Review it before deleting.');
    fs.unlinkSync(file);
    return null;
  }
  if (command === 'test-upsert') {
    if (data.revision !== undefined && data.revision !== node?.revision)
      throw new Error('This case has changed. Cancel and reopen the editor to review the latest revision.');
    const title = field(data.title, 'title', 300);
    const steps = field(data.steps, 'steps');
    const expected = field(data.expected, 'expected result');
    const android = mergeAndroid(node?.android, data.android);
    const sameAndroid = Object.keys(androidFields).every(key => android[key] === node?.android?.[key]);
    const sameCase = sameAndroid && node?.title === title && node.steps === steps && node.expected === expected;
    const runPrompt = data.runPrompt === undefined
      ? (sameCase && node.runPrompt) || defaultRunPrompt({ title })
      : field(data.runPrompt, 'run prompt', 4000);
    if (sameCase && (node.runPrompt ?? defaultRunPrompt(node)) === runPrompt) return node;
    node = { key, title, steps, expected, android, runPrompt, revision: (node?.revision ?? 0) + 1, runs: node?.runs ?? [] };
  } else {
    if (!node) throw new Error('Unknown test case: ' + key);
    if (command === 'test-get') return node;
    if (command !== 'test-result') throw new Error('Unknown testing operation.');
    const runId = field(data.runId, 'run id', 160);
    const actual = field(data.actual, 'observed result');
    const device = field(data.device, 'device', 300);
    if (!['passed', 'failed', 'blocked'].includes(data.status)) throw new Error('Invalid test status.');
    const previous = node.runs.find(run => run.runId === runId);
    if (previous) {
      if (previous.actual === actual && previous.device === device && previous.status === data.status && previous.revision === data.revision) return node;
      throw new Error('Run id already recorded with different results.');
    }
    if (data.revision !== node.revision) throw new Error('Case changed. Read it again before running.');
    node.runs.push({ runId, revision: node.revision, at: new Date().toISOString(), device,
      status: data.status, actual, android: node.android, steps: node.steps, expected: node.expected });
  }
  writeJsonAtomic(file, node);
  return node;
}
function defaultRunPrompt(node) {
  return 'Verify “' + node.title + '” using the saved starting conditions, UI steps and expected result.';
}

function buildRunPrompt(node) {
  return [
    'Run the Flow Android test case ' + JSON.stringify(node.title) + ' in this workspace.',
    'Read flow_get_test_case with key ' + JSON.stringify(node.key) + '. I selected revision ' + node.revision +
      '. If the revision has changed, show me the updated case before running it.',
    node.runPrompt ?? defaultRunPrompt(node),
    'Use flow_android_action to list devices. Ask which serial to use if several are attached. Check the saved prerequisites, perform the steps in order, and inspect the UI after each action.',
    'Compare the observed UI with the saved expected result. Use flow_record_test_result on the same key and tested revision with the device, a fresh runId, and Markdown observations. Mark passed only for a verified match, failed for an observed mismatch, or blocked when you cannot verify the outcome.',
    'Keep the repository read-only. Never commit or push. Stop before dangerous commands or irreversible actions and ask me to perform them myself.',
  ].join('\n\n');
}

module.exports = { testingCommand, buildRunPrompt };
