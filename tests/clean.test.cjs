'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const clean = require('../src/extension/clean.cjs');
const installer = require('../src/extension/installer.cjs');
const protocol = require('../src/extension/protocol.cjs');

for (const keep of [true, false]) {
  test('Flow cleanup backs up all data and ' + (keep ? 'preserves' : 'removes') + ' the originals', async t => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-clean-'));
    t.after(() => fs.rmSync(home, { recursive: true, force: true }));
    const root = path.join(home, 'data');
    const env = { HOME: home, FLOW_CLI_DIR: path.join(home, 'bin'), CLAUDE_CONFIG_DIR: path.join(home, 'claude') };
    const cli = installer.installCli({ appDataDir: root, extensionPath: path.resolve(__dirname, '..'), env });
    const skill = installer.installClaudeIntegration({ env });
    const key = protocol.workspaceKey(home);
    protocol.setWorkspaceEntry(root, key, { projectId: 'p', workspacePath: home });
    const snapshot = { format: 'flow-backup', projects: [{ id: 'p' }] };
    protocol.writeProjectBackup(root, 'p', snapshot);
    const files = clean.dataFiles(root);
    assert.equal(files.length, 2);
    await assert.rejects(clean.backupData(root, root, snapshot, files), /outside/);
    const folder = await clean.backupData(root, home, snapshot, files);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(folder, 'projects.flow.json'))), snapshot);
    fs.writeFileSync(path.join(root, 'backups', 'personal.txt'), 'keep');
    clean.removeFiles(root, keep ? [] : files, env);
    for (const name of files) {
      assert.equal(fs.existsSync(path.join(root, name)), keep);
      assert.ok(fs.existsSync(path.join(folder, name)));
    }
    assert.ok(fs.existsSync(path.join(root, 'backups', 'personal.txt')));
    for (const file of [...skill.files, cli.shimPath, cli.toolsDir]) assert.equal(fs.existsSync(file), false);
    clean.removeFiles(root, [], env);
  });
}

test('Flow cleanup removes the Codex MCP registration and prompt', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-clean-codex-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const root = path.join(home, 'data');
  const bin = path.join(home, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'codex'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const env = {
    HOME: home,
    FLOW_CLI_DIR: bin,
    CODEX_HOME: path.join(home, 'codex'),
    PATH: bin,
  };
  installer.installCli({ appDataDir: root, extensionPath: path.resolve(__dirname, '..'), env });
  const codex = installer.installCodexIntegration({ env });
  assert.equal(codex.ok, true);

  // Registered with the explicit stable CLI copy, as setup does when the
  // shim directory is not on PATH.
  const config = path.join(env.CODEX_HOME, 'config.toml');
  fs.mkdirSync(env.CODEX_HOME, { recursive: true });
  fs.writeFileSync(config, [
    'model = "o3"',
    '[mcp_servers.flow]',
    `command = ${JSON.stringify(process.execPath)}`,
    `args = [${JSON.stringify(installer.cliEntryPath(root))}, "mcp"]`,
    '',
  ].join('\n'));

  assert.deepEqual(await clean.removeMcp(root, env), ['codex']);

  clean.removeFiles(root, [], env);
  assert.equal(fs.existsSync(path.join(env.CODEX_HOME, 'prompts', 'flow-help.md')), false);
});

test('Flow cleanup leaves a foreign Codex server alone', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-clean-foreign-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const root = path.join(home, 'data');
  const bin = path.join(home, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'codex'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const env = { HOME: home, FLOW_CLI_DIR: bin, CODEX_HOME: path.join(home, 'codex'), PATH: bin };
  const config = path.join(env.CODEX_HOME, 'config.toml');
  fs.mkdirSync(env.CODEX_HOME, { recursive: true });
  fs.writeFileSync(config, [
    '[mcp_servers.flow]',
    'command = "/opt/other/server"',
    'args = ["serve"]',
    '',
  ].join('\n'));

  assert.deepEqual(await clean.removeMcp(root, env), []);
});

test('Flow cleanup reports a missing codex CLI for an ours registration', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-clean-nocodex-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const root = path.join(home, 'data');
  const env = { HOME: home, FLOW_CLI_DIR: path.join(home, 'bin'), CODEX_HOME: path.join(home, 'codex'), PATH: '/usr/bin' };
  installer.installCli({ appDataDir: root, extensionPath: path.resolve(__dirname, '..'), env });
  const config = path.join(env.CODEX_HOME, 'config.toml');
  fs.mkdirSync(env.CODEX_HOME, { recursive: true });
  fs.writeFileSync(config, [
    '[mcp_servers.flow]',
    `command = ${JSON.stringify(process.execPath)}`,
    `args = [${JSON.stringify(installer.cliEntryPath(root))}, "mcp"]`,
    '',
  ].join('\n'));

  await assert.rejects(clean.removeMcp(root, env), /Restore the codex CLI/);
});

test('Flow cleanup removes the Copilot MCP registration', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-clean-copilot-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const root = path.join(home, 'data');
  const bin = path.join(home, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'copilot'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const env = {
    HOME: home,
    FLOW_CLI_DIR: bin,
    COPILOT_HOME: path.join(home, 'copilot'),
    PATH: bin,
  };
  installer.installCli({ appDataDir: root, extensionPath: path.resolve(__dirname, '..'), env });

  // Registered with the explicit stable CLI copy, as setup does when the
  // shim directory is not on PATH.
  const config = path.join(env.COPILOT_HOME, 'mcp-config.json');
  fs.mkdirSync(env.COPILOT_HOME, { recursive: true });
  fs.writeFileSync(config, JSON.stringify({
    mcpServers: {
      flow: {
        command: process.execPath,
        args: [installer.cliEntryPath(root), 'mcp'],
        tools: ['*'],
      },
    },
  }));

  assert.deepEqual(await clean.removeMcp(root, env), ['copilot']);
});

test('Flow cleanup leaves a foreign Copilot server alone', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-clean-copilotx-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const root = path.join(home, 'data');
  const bin = path.join(home, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'copilot'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const env = { HOME: home, FLOW_CLI_DIR: bin, COPILOT_HOME: path.join(home, 'copilot'), PATH: bin };
  const config = path.join(env.COPILOT_HOME, 'mcp-config.json');
  fs.mkdirSync(env.COPILOT_HOME, { recursive: true });
  fs.writeFileSync(config, JSON.stringify({
    mcpServers: {
      flow: { command: '/opt/other/server', args: ['serve'] },
    },
  }));

  assert.deepEqual(await clean.removeMcp(root, env), []);
  assert.equal(fs.existsSync(config), true);
});

test('Flow cleanup reports a missing copilot CLI for an ours registration', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-clean-nocopilot-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const root = path.join(home, 'data');
  const bin = path.join(home, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  const env = { HOME: home, FLOW_CLI_DIR: bin, COPILOT_HOME: path.join(home, 'copilot'), PATH: bin };
  installer.installCli({ appDataDir: root, extensionPath: path.resolve(__dirname, '..'), env });
  const config = path.join(env.COPILOT_HOME, 'mcp-config.json');
  fs.mkdirSync(env.COPILOT_HOME, { recursive: true });
  fs.writeFileSync(config, JSON.stringify({
    mcpServers: {
      flow: {
        command: process.execPath,
        args: [installer.cliEntryPath(root), 'mcp'],
      },
    },
  }));

  await assert.rejects(clean.removeMcp(root, env), /Restore the copilot CLI/);
});
