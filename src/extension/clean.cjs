'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const installer = require('./installer.cjs');
const setup = require('./setup.cjs');
const protocol = require('./protocol.cjs');

function stat(file) {
  return fs.lstatSync(file, { throwIfNoEntry: false });
}

function prune(dir) {
  if (!stat(dir)?.isDirectory()) return;
  if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
}

// FLOW_DATA_DIR can point to a shared folder. Match installer/protocol paths
// and never traverse a symlink while looking for generated artifacts.
function dataFiles(root) {
  const files = [];
  function match(dir, pattern, kind) {
    const parent = path.join(root, dir);
    if (!stat(parent)?.isDirectory()) return;
    for (const entry of fs.readdirSync(parent, { withFileTypes: true })) {
      if (pattern.test(entry.name) && entry[kind]()) files.push(path.join(dir, entry.name));
    }
  }
  if (stat(path.join(root, 'workspaces.json'))?.isFile()) {
    const map = JSON.parse(fs.readFileSync(path.join(root, 'workspaces.json'), 'utf8'));
    if (map?.workspaces && map.version === protocol.WORKSPACE_MAP_VERSION) files.push('workspaces.json');
  }
  match('backups', /\.flow\.json$/, 'isFile');
  match('testing', /^[a-f0-9]{16}$/, 'isDirectory');
  match('document-history', /^[a-f0-9]{64}$/, 'isDirectory');
  return files;
}

async function backupData(root, destination, projects, files) {
  const parent = await fs.promises.realpath(destination);
  if (protocol.isInsideWorkspace(await fs.promises.realpath(root), parent)) {
    throw new Error('Choose a backup folder outside the Flow data directory.');
  }
  const folder = await fs.promises.mkdtemp(path.join(parent, 'flow-backup-'));
  try {
    await fs.promises.writeFile(path.join(folder, 'projects.flow.json'), JSON.stringify(projects), { mode: 0o600 });
    for (const name of files) {
      const target = path.join(folder, name);
      await fs.promises.mkdir(path.dirname(target), { recursive: true });
      await fs.promises.cp(path.join(root, name), target, { recursive: true, verbatimSymlinks: true });
    }
    return folder;
  } catch (error) {
    await fs.promises.rm(folder, { recursive: true, force: true });
    throw error;
  }
}

/** Body of the [mcp_servers.<name>] table in a Codex config.toml, if present. */
function codexTomlSection(text, name) {
  const header = `[mcp_servers.${name}]`;
  const start = text.indexOf(header);
  if (start === -1) return null;
  let end = text.indexOf('\n[', start + header.length);
  if (end === -1) end = text.length;
  return text.slice(start, end);
}

/**
 * Recognizes the launch command Flow registers for any MCP client: args end
 * with `mcp` and are either the PATH shim (`flow mcp`) or the explicit stable
 * CLI copy (node <cliEntryPath> mcp).
 */
function isOurServer(server, root) {
  if (!server || typeof server !== 'object') return false;
  const args = server.args;
  return Array.isArray(args) && args.at(-1) === 'mcp' &&
    ((args.length === 1 && server.command === 'flow') ||
     (args.length === 2 && args[0] === installer.cliEntryPath(root)));
}

/** Parses the command/args body of a [mcp_servers.<name>] table in config.toml. */
function codexServerEntry(section) {
  const command = /(?:^|\n)\s*command\s*=\s*"((?:[^"\\]|\\.)*)"/.exec(section)?.[1];
  const argsText = /(?:^|\n)\s*args\s*=\s*\[([^\]]*)\]/.exec(section)?.[1];
  if (!argsText) return null;
  const args = [...argsText.matchAll(/"((?:[^"\\]|\\.)*)"/g)]
    .map((match) => JSON.parse(`"${match[1]}"`));
  return { command, args };
}

function isOurCodexServer(section, root) {
  const entry = codexServerEntry(section);
  return Boolean(entry) && isOurServer(entry, root);
}

async function removeMcp(root, env = process.env) {
  const home = env.HOME || env.USERPROFILE || os.homedir();
  const removed = [];
  const configDir = installer.claudeHome(env);
  const configs = [path.join(configDir, '.claude.json'), path.join(home, '.claude.json')];
  for (const file of configs) {
    if (!fs.existsSync(file)) continue;
    const server = JSON.parse(fs.readFileSync(file, 'utf8')).mcpServers?.flow;
    if (!server) continue;
    if (!isOurServer(server, root)) break;
    const claude = setup.findClaude(env);
    if (!claude) throw new Error('Flow is registered with Claude. Restore the claude CLI to PATH and retry Flow: Clean.');
    const result = await setup.runAgentCli(require('node:child_process').execFile, claude,
      ['mcp', 'remove', '--scope', 'user', 'flow'], { env, timeout: 30000, windowsHide: true }, process.platform);
    if (!result.ok) throw new Error(result.stderr || result.error?.message || 'Claude could not remove the Flow MCP server.');
    removed.push('claude');
    break;
  }
  const codexConfig = path.join(installer.codexHome(env), 'config.toml');
  if (fs.existsSync(codexConfig)) {
    const section = codexTomlSection(fs.readFileSync(codexConfig, 'utf8'), 'flow');
    if (section && isOurCodexServer(section, root)) {
      const codex = setup.findCodex(env);
      if (!codex) throw new Error('Flow is registered with Codex. Restore the codex CLI to PATH and retry Flow: Clean.');
      const result = await setup.runAgentCli(require('node:child_process').execFile, codex,
        ['mcp', 'remove', 'flow'], { env, timeout: 30000, windowsHide: true }, process.platform);
      if (!result.ok) throw new Error(result.stderr || result.error?.message || 'Codex could not remove the Flow MCP server.');
      removed.push('codex');
    }
  }
  const copilotConfig = path.join(installer.copilotHome(env), 'mcp-config.json');
  if (fs.existsSync(copilotConfig)) {
    const server = setup.copilotFlowServer(env);
    if (server && isOurServer(server, root)) {
      const copilot = setup.findCopilot(env);
      if (!copilot) throw new Error('Flow is registered with Copilot. Restore the copilot CLI to PATH and retry Flow: Clean.');
      const result = await setup.runAgentCli(require('node:child_process').execFile, copilot,
        ['mcp', 'remove', 'flow'], { env, timeout: 30000, windowsHide: true }, process.platform);
      if (!result.ok) throw new Error(result.stderr || result.error?.message || 'Copilot could not remove the Flow MCP server.');
      removed.push('copilot');
    }
  }
  return removed;
}

function removeFiles(root, files, env = process.env) {
  const shim = installer.installPaths({ env }).file;
  if (stat(shim)?.isFile() && fs.readFileSync(shim, 'utf8').includes(installer.SHIM_MARKER)) fs.unlinkSync(shim);
  const integrationFiles = [
    [installer.claudeHome(env), ['skills/flow/SKILL.md', 'commands/flow-help.md']],
    [installer.codexHome(env), ['prompts/flow-help.md']],
  ];
  for (const [home, names] of integrationFiles) {
    for (const name of names) {
      const file = path.join(home, name);
      if (stat(file)?.isFile() && fs.realpathSync(path.dirname(file)) === path.join(fs.realpathSync(home), path.dirname(name)) &&
          setup.isFlowSkillFile(file)) {
        fs.unlinkSync(file);
        if (name.startsWith('skills/')) prune(path.dirname(file));
      }
    }
  }
  const tools = installer.toolsDir(root);
  if (stat(tools)?.isDirectory() && protocol.readJson(path.join(tools, 'package.json'))?.name === 'flow-docs-cli') {
    for (const name of [...installer.CLI_SOURCES.map(([, target]) => target), 'package.json']) {
      const file = path.join(tools, name);
      if (stat(file)?.isFile() && fs.realpathSync(path.dirname(file)) === path.join(fs.realpathSync(tools), path.dirname(name))) {
        fs.unlinkSync(file);
      }
    }
    for (const dir of ['src/extension', 'src', 'cli', '.']) {
      const target = path.join(tools, dir);
      if (stat(target)?.isDirectory() && fs.realpathSync(target) === path.join(fs.realpathSync(tools), dir)) prune(target);
    }
  }
  for (const name of files) fs.rmSync(path.join(root, name), { recursive: true, force: true });
  for (const dir of ['queue', 'results']) {
    const parent = path.join(root, dir);
    if (!stat(parent)?.isDirectory()) continue;
    for (const entry of fs.readdirSync(parent, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^[a-f0-9]{16}$/.test(entry.name)) continue;
      const child = path.join(parent, entry.name);
      for (const file of fs.readdirSync(child, { withFileTypes: true })) {
        if (file.isFile() && file.name.endsWith('.json')) fs.unlinkSync(path.join(child, file.name));
      }
      prune(child);
    }
    prune(parent);
  }
  for (const dir of ['run', 'document-history', 'testing', 'backups']) prune(path.join(root, dir));
  prune(root);
}

module.exports = { backupData, dataFiles, removeFiles, removeMcp };
