'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const setup = require('../src/extension/setup.cjs');
const installer = require('../src/extension/installer.cjs');

const REPO_ROOT = path.resolve(__dirname, '..');

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeExecutable(dir, name) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  fs.writeFileSync(file, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  try {
    fs.chmodSync(file, 0o755);
  } catch {
    /* ignore */
  }
  return file;
}

function fakeExecFile({
  list = '',
  getError = null,
  addError = null,
  addStderr = '',
} = {}) {
  const calls = [];
  const impl = (file, args, options, callback) => {
    calls.push({ file, args, options });
    if (args[0] === 'mcp' && args[1] === 'list') {
      callback(null, list, '');
      return;
    }
    if (args[0] === 'mcp' && args[1] === 'get') {
      callback(getError, '', getError ? String(getError.message || getError) : '');
      return;
    }
    if (args[0] === 'mcp' && args[1] === 'add') {
      callback(addError, '', addStderr);
      return;
    }
    callback(null, '', '');
  };
  return { impl, calls };
}

function baseOptions(extra = {}) {
  const home = tempDir('flow-setup-home-');
  const appData = tempDir('flow-setup-data-');
  const workspace = tempDir('flow-setup-ws-');
  const claudeBin = tempDir('flow-setup-claude-');
  const codexBin = tempDir('flow-setup-codex-');
  const copilotBin = tempDir('flow-setup-copilot-');
  const nodeBin = path.dirname(process.execPath);
  makeExecutable(claudeBin, 'claude');
  makeExecutable(codexBin, 'codex');
  makeExecutable(copilotBin, 'copilot');
  return {
    extensionPath: REPO_ROOT,
    appDataDir: appData,
    workspacePath: workspace,
    homedir: home,
    platform: 'linux',
    env: {
      HOME: home,
      PATH: [
        path.join(home, '.local', 'bin'),
        claudeBin,
        codexBin,
        copilotBin,
        nodeBin,
      ].join(path.delimiter),
    },
    ...extra,
  };
}

test(
  'one-click setup installs the CLI, skill, and MCP registration',
  { skip: process.platform === 'win32' },
  async () => {
    const options = baseOptions();
    const exec = fakeExecFile({ list: 'No MCP servers configured.' });

    const result = await setup.setupAll({
      ...options,
      execFileImpl: exec.impl,
    });

    assert.equal(result.ok, true);
    assert.deepEqual(result.agents, ['claude']);
    assert.equal(result.cli.ok, true);
    assert.equal(result.cli.onPath, true);
    assert.equal(result.integrations.claude.ok, true);
    assert.equal(result.integrations.claude.mcp.status, 'added');
    assert.equal(exec.calls.length, 2);
    assert.deepEqual(exec.calls[0].args, ['mcp', 'list']);
    assert.deepEqual(exec.calls[1].args, [
      'mcp',
      'add',
      '--scope',
      'user',
      'flow',
      '--',
      'flow',
      'mcp',
    ]);

    assert.ok(fs.existsSync(result.cli.shimPath));
    assert.ok(
      fs.existsSync(
        path.join(options.homedir, '.claude', 'skills', 'flow', 'SKILL.md'),
      ),
    );

    const state = setup.isSetupComplete({
      appDataDir: options.appDataDir,
      env: options.env,
      platform: options.platform,
      homedir: options.homedir,
    });
    assert.equal(state.complete, true);
    assert.equal(state.agents.claude, true);
    assert.equal(state.agents.codex, false);
  },
);

test(
  'configures Codex when it is the selected assistant',
  { skip: process.platform === 'win32' },
  async () => {
    const options = baseOptions();
    const exec = fakeExecFile({
      getError: new Error("No MCP server named 'flow' found."),
    });

    const result = await setup.setupAll({
      ...options,
      agents: ['codex'],
      execFileImpl: exec.impl,
    });

    assert.equal(result.ok, true);
    assert.deepEqual(result.agents, ['codex']);
    assert.equal(result.integrations.codex.ok, true);
    assert.equal(result.integrations.claude, undefined);
    assert.equal(result.integrations.codex.mcp.status, 'added');
    assert.equal(exec.calls.length, 2);
    assert.deepEqual(exec.calls[0].args, ['mcp', 'get', 'flow']);
    assert.deepEqual(exec.calls[1].args, [
      'mcp',
      'add',
      'flow',
      '--',
      'flow',
      'mcp',
    ]);

    const promptFile = path.join(
      options.homedir,
      '.codex',
      'prompts',
      'flow-help.md',
    );
    assert.ok(fs.existsSync(promptFile));
    assert.match(fs.readFileSync(promptFile, 'utf8'), /flow help --json/);
    assert.equal(
      fs.existsSync(path.join(options.homedir, '.claude')),
      false,
    );

    const state = setup.isSetupComplete({
      appDataDir: options.appDataDir,
      env: options.env,
      platform: options.platform,
      homedir: options.homedir,
    });
    assert.equal(state.complete, true);
    assert.equal(state.agents.codex, true);
    assert.equal(state.agents.claude, false);
  },
);

test(
  'configures the GitHub Copilot CLI when it is the selected assistant',
  { skip: process.platform === 'win32' },
  async () => {
    const options = baseOptions();
    const copilotHome = tempDir('flow-setup-copilot-home-');
    options.env = { ...options.env, COPILOT_HOME: copilotHome };
    const exec = fakeExecFile({
      getError: new Error("No MCP server named 'flow' found."),
    });

    const result = await setup.setupAll({
      ...options,
      agents: ['copilot'],
      execFileImpl: exec.impl,
    });

    assert.equal(result.ok, true);
    assert.deepEqual(result.agents, ['copilot']);
    assert.equal(result.integrations.copilot.ok, true);
    assert.equal(result.integrations.claude, undefined);
    assert.equal(result.integrations.copilot.mcp.status, 'added');
    assert.equal(exec.calls.length, 2);
    assert.deepEqual(exec.calls[0].args, ['mcp', 'get', 'flow']);
    assert.deepEqual(exec.calls[1].args, [
      'mcp',
      'add',
      'flow',
      '--',
      'flow',
      'mcp',
    ]);
    // No integration files: the Copilot integration is registration only.
    assert.deepEqual(result.integrations.copilot.install.files, []);
    assert.equal(fs.existsSync(path.join(options.homedir, '.claude')), false);
    assert.equal(fs.existsSync(path.join(options.homedir, '.codex')), false);

    // Simulate what `copilot mcp add` persists, then verify detection.
    fs.writeFileSync(
      path.join(copilotHome, 'mcp-config.json'),
      JSON.stringify({
        mcpServers: { flow: { command: 'flow', args: ['mcp'], tools: ['*'] } },
      }),
    );
    const state = setup.isSetupComplete({
      appDataDir: options.appDataDir,
      env: options.env,
      platform: options.platform,
      homedir: options.homedir,
    });
    assert.equal(state.complete, true);
    assert.equal(state.agents.copilot, true);
    assert.equal(state.agents.claude, false);
    assert.equal(state.agents.codex, false);
  },
);

test(
  'reports an already-registered Copilot server without adding it again',
  { skip: process.platform === 'win32' },
  async () => {
    const options = baseOptions();
    const exec = fakeExecFile({});
    const result = await setup.setupAll({
      ...options,
      agents: ['copilot'],
      execFileImpl: exec.impl,
    });
    assert.equal(result.integrations.copilot.mcp.status, 'already');
    assert.equal(exec.calls.length, 1);
    assert.deepEqual(exec.calls[0].args, ['mcp', 'get', 'flow']);
  },
);

test(
  'reports a failed Copilot registration with the CLI error detail',
  { skip: process.platform === 'win32' },
  async () => {
    const options = baseOptions();
    const exec = fakeExecFile({
      getError: new Error('not configured'),
      addError: new Error('exited with code 127'),
      addStderr: 'GitHub Copilot CLI was not found. Run copilot in a terminal to install it.',
    });
    const result = await setup.setupAll({
      ...options,
      agents: ['copilot'],
      execFileImpl: exec.impl,
    });
    assert.equal(result.integrations.copilot.mcp.status, 'failed');
    assert.match(
      result.integrations.copilot.mcp.detail,
      /GitHub Copilot CLI was not found/,
    );
  },
);

test(
  'one-click setup can configure both assistants in one run',
  { skip: process.platform === 'win32' },
  async () => {
    const options = baseOptions();
    const exec = fakeExecFile({
      list: 'No MCP servers configured.',
      getError: new Error("No MCP server named 'flow' found."),
    });

    const result = await setup.setupAll({
      ...options,
      agents: ['claude', 'codex', 'future-agent'],
      execFileImpl: exec.impl,
    });

    assert.equal(result.ok, true);
    assert.deepEqual(result.agents, ['claude', 'codex']);
    assert.equal(result.integrations.claude.mcp.status, 'added');
    assert.equal(result.integrations.codex.mcp.status, 'added');
    assert.equal(exec.calls.length, 4);
    assert.deepEqual(
      exec.calls.map((call) => [call.args[0], call.args[1]]),
      [
        ['mcp', 'list'],
        ['mcp', 'add'],
        ['mcp', 'get'],
        ['mcp', 'add'],
      ],
    );
    assert.ok(
      fs.existsSync(
        path.join(options.homedir, '.claude', 'skills', 'flow', 'SKILL.md'),
      ),
    );
    assert.ok(
      fs.existsSync(path.join(options.homedir, '.codex', 'prompts', 'flow-help.md')),
    );
  },
);

test(
  'skips MCP registration when flow is already listed',
  { skip: process.platform === 'win32' },
  async () => {
    const options = baseOptions();
    const exec = fakeExecFile({
      list: 'Checking MCP server health...\n\nflow: flow mcp - ✔ Connected',
    });
    const result = await setup.setupAll({
      ...options,
      execFileImpl: exec.impl,
    });
    assert.equal(result.integrations.claude.mcp.status, 'already');
    assert.equal(exec.calls.length, 1);
  },
);

test(
  'reports an already-registered Codex server without adding it again',
  { skip: process.platform === 'win32' },
  async () => {
    const options = baseOptions();
    const exec = fakeExecFile({});
    const result = await setup.setupAll({
      ...options,
      agents: ['codex'],
      execFileImpl: exec.impl,
    });
    assert.equal(result.integrations.codex.mcp.status, 'already');
    assert.equal(exec.calls.length, 1);
    assert.deepEqual(exec.calls[0].args, ['mcp', 'get', 'flow']);
  },
);

test(
  'reports a missing assistant CLI and still installs the other pieces',
  { skip: process.platform === 'win32' },
  async () => {
    const options = baseOptions();
    options.env = {
      HOME: options.homedir,
      PATH: [
        path.join(options.homedir, '.local', 'bin'),
        path.dirname(process.execPath),
      ].join(path.delimiter),
    };
    const result = await setup.setupAll({
      ...options,
      agents: ['claude', 'codex', 'copilot'],
      execFileImpl: fakeExecFile({}).impl,
    });
    assert.equal(result.cli.ok, true);
    assert.equal(result.integrations.claude.ok, true);
    assert.equal(result.integrations.codex.ok, true);
    assert.equal(result.integrations.copilot.ok, true);
    assert.equal(result.integrations.claude.mcp.status, 'claude-missing');
    assert.match(result.integrations.claude.mcp.command, /claude mcp add/);
    assert.equal(result.integrations.codex.mcp.status, 'codex-missing');
    assert.match(result.integrations.codex.mcp.command, /codex mcp add/);
    assert.equal(result.integrations.copilot.mcp.status, 'copilot-missing');
    assert.match(result.integrations.copilot.mcp.command, /copilot mcp add/);
    assert.equal(result.ok, true);
  },
);

test(
  'does not overwrite a foreign Claude skill',
  { skip: process.platform === 'win32' },
  async () => {
    const options = baseOptions();
    const skillFile = path.join(
      options.homedir,
      '.claude',
      'skills',
      'flow',
      'SKILL.md',
    );
    const commandFile = path.join(
      options.homedir,
      '.claude',
      'commands',
      'flow-help.md',
    );
    fs.mkdirSync(path.dirname(skillFile), { recursive: true });
    fs.mkdirSync(path.dirname(commandFile), { recursive: true });
    fs.writeFileSync(skillFile, '---\nname: someone-else\n---\n');
    fs.writeFileSync(commandFile, 'not the flow command\n');

    const result = await setup.setupAll({
      ...options,
      execFileImpl: fakeExecFile({}).impl,
    });
    assert.equal(result.integrations.claude.ok, false);
    assert.equal(result.integrations.claude.conflict, true);
    assert.match(fs.readFileSync(skillFile, 'utf8'), /someone-else/);
  },
);

test(
  'does not overwrite a foreign Codex prompt',
  { skip: process.platform === 'win32' },
  async () => {
    const options = baseOptions();
    const promptFile = path.join(
      options.homedir,
      '.codex',
      'prompts',
      'flow-help.md',
    );
    fs.mkdirSync(path.dirname(promptFile), { recursive: true });
    fs.writeFileSync(promptFile, 'someone else owns this prompt\n');

    const result = await setup.setupAll({
      ...options,
      agents: ['codex'],
      execFileImpl: fakeExecFile({}).impl,
    });
    assert.equal(result.integrations.codex.ok, false);
    assert.equal(result.integrations.codex.conflict, true);
    assert.equal(result.integrations.codex.mcp.status, 'already');
    assert.match(fs.readFileSync(promptFile, 'utf8'), /someone else owns/);
  },
);

test(
  'upgrades Flow-owned integration files that are outdated',
  { skip: process.platform === 'win32' },
  async () => {
    const options = baseOptions();
    const promptFile = path.join(
      options.homedir,
      '.codex',
      'prompts',
      'flow-help.md',
    );
    fs.mkdirSync(path.dirname(promptFile), { recursive: true });
    fs.writeFileSync(promptFile, 'Run `flow help --json`.\n');

    const result = await setup.setupAll({
      ...options,
      agents: ['codex'],
      execFileImpl: fakeExecFile({}).impl,
    });
    assert.equal(result.integrations.codex.ok, true);
    assert.equal(result.integrations.codex.upgraded, true);
    assert.match(fs.readFileSync(promptFile, 'utf8'), /flow help --json/);
  },
);

test(
  'does not overwrite a foreign flow executable',
  { skip: process.platform === 'win32' },
  async () => {
    const options = baseOptions();
    const shim = path.join(options.homedir, '.local', 'bin', 'flow');
    fs.mkdirSync(path.dirname(shim), { recursive: true });
    fs.writeFileSync(shim, '#!/bin/sh\necho foreign\n', { mode: 0o755 });

    const result = await setup.setupAll({
      ...options,
      execFileImpl: fakeExecFile({}).impl,
    });
    assert.equal(result.cli.ok, false);
    assert.equal(result.cli.conflict, true);
    assert.equal(result.integrations.claude.mcp.status, 'cli-missing');
    assert.match(fs.readFileSync(shim, 'utf8'), /foreign/);
  },
);

test('quotes Windows command-line arguments safely', () => {
  assert.equal(setup.winQuote('mcp'), 'mcp');
  assert.equal(setup.winQuote('C:\\Program Files\\flow.cmd'), '"C:\\Program Files\\flow.cmd"');
  assert.equal(setup.winQuote('a&b'), '"a&b"');
});

test('recognizes Flow-owned Claude files', () => {
  const home = tempDir('flow-setup-own-');
  const skill = path.join(home, 'skills', 'flow', 'SKILL.md');
  const command = path.join(home, 'commands', 'flow-help.md');
  fs.mkdirSync(path.dirname(skill), { recursive: true });
  fs.mkdirSync(path.dirname(command), { recursive: true });
  fs.writeFileSync(skill, '---\nname: flow\ndescription: test\n---\n');
  fs.writeFileSync(command, 'Run `flow help --json`.\n');
  assert.equal(setup.isFlowSkillFile(skill), true);
  assert.equal(setup.isFlowSkillFile(command), true);

  fs.writeFileSync(skill, '---\nname: other\n---\n');
  assert.equal(setup.isFlowSkillFile(skill), false);
  assert.equal(installer.findExecutable('definitely-not-installed', '', 'linux'), null);
});

test('the agent list stays in registry order and is easy to extend', () => {
  const agents = setup.listAgents();
  assert.deepEqual(
    agents.map((agent) => agent.id),
    ['claude', 'codex', 'copilot'],
  );
  for (const agent of agents) {
    assert.ok(agent.label);
    assert.ok(agent.detail);
    assert.ok(setup.agentMeta(agent.id));
  }
  assert.equal(setup.agentMeta('future-agent'), null);
});
