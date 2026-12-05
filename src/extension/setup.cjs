'use strict';

/**
 * One-click setup orchestration: CLI, per-assistant integration files, and
 * MCP registration.
 *
 * The only processes this module runs are the official assistant CLIs
 * (`claude mcp list` / `claude mcp add`, `codex mcp get` / `codex mcp add`,
 * `copilot mcp get` / `copilot mcp add`) with fixed arguments. It never runs a
 * shell command supplied by a user, and it never writes to a workspace.
 *
 * The AGENTS registry below is the single list of supported assistants. To add
 * one, implement its hooks: installFiles, filesAreOurs, registerMcp, and
 * isConfigured. The setup QuickPick, summary, and completeness check read the
 * same list.
 */

const fs = require('fs');
const path = require('path');
const installer = require('./installer.cjs');

const ANSI_PATTERN = /\u001b\[[0-9;]*m/g;

function isFlowSkillFile(file) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    if (file.endsWith('SKILL.md')) return /^name:\s*flow\s*$/m.test(text);
    return /Flow terminal commands/.test(text) || /flow help --json/.test(text);
  } catch {
    return false;
  }
}

function runProcess(execFileImpl, file, args, options) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    try {
      execFileImpl(file, args, options, (error, stdout, stderr) => {
        done({
          ok: !error,
          error: error || null,
          stdout: String(stdout || ''),
          stderr: String(stderr || ''),
        });
      });
    } catch (error) {
      done({ ok: false, error, stdout: '', stderr: '' });
    }
  });
}

function findClaude(env = process.env, platform = process.platform) {
  return installer.findExecutable('claude', env.PATH, platform);
}

function findCodex(env = process.env, platform = process.platform) {
  return installer.findExecutable('codex', env.PATH, platform);
}

function findCopilot(env = process.env, platform = process.platform) {
  return installer.findExecutable('copilot', env.PATH, platform);
}

/** Quotes one fixed argument for a Windows cmd.exe command line. */
function winQuote(value) {
  const text = String(value);
  if (/[\s"&|<>^]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/**
 * Assistant CLIs are usually .cmd shims on Windows, which execFile cannot
 * start directly. Run them through cmd.exe with fixed, quoted arguments.
 */
function runAgentCli(execFileImpl, cliPath, args, options, platform) {
  if (platform === 'win32') {
    const commandLine = [cliPath, ...args].map(winQuote).join(' ');
    const comspec = options.comspec || process.env.ComSpec || 'cmd.exe';
    return runProcess(
      execFileImpl,
      comspec,
      ['/d', '/s', '/c', commandLine],
      options,
    );
  }
  return runProcess(execFileImpl, cliPath, args, options);
}

function mcpExecOptions(options) {
  return {
    cwd: options.workspacePath || process.cwd(),
    timeout: 30_000,
    windowsHide: true,
    env: { ...process.env, ...options.env },
  };
}

function mcpAddFailure(add, fallbackMessage) {
  const text = `${add.stdout}\n${add.stderr}`.replace(ANSI_PATTERN, '').trim();
  if (/already exists|already configured|already added/i.test(text)) {
    return { status: 'already' };
  }
  return {
    status: 'failed',
    detail: text || (add.error && add.error.message) || fallbackMessage,
  };
}

async function registerClaudeMcp(options = {}) {
  const platform = options.platform || process.platform;
  const env = options.env || process.env;
  const appDataDir = options.appDataDir;
  const execFileImpl = options.execFileImpl || require('child_process').execFile;
  const command = installer.mcpCommandFor({
    appDataDir,
    env,
    platform,
    installDir: options.installDir,
    forceExplicit: options.forceExplicit === true,
  });

  const claudePath = findClaude(env, platform);
  if (!claudePath) {
    return { status: 'claude-missing', command };
  }
  if (!appDataDir || !fs.existsSync(installer.cliEntryPath(appDataDir))) {
    return { status: 'cli-missing', command };
  }

  const execOptions = mcpExecOptions(options);
  const list = await runAgentCli(
    execFileImpl,
    claudePath,
    ['mcp', 'list'],
    execOptions,
    platform,
  );
  const listed = list.stdout.replace(ANSI_PATTERN, '');
  if (/^\s*flow\s*:/m.test(listed)) {
    return { status: 'already', command };
  }

  const launchArgs = installer.mcpLaunchArgs({
    appDataDir,
    env,
    platform,
    installDir: options.installDir,
    forceExplicit: options.forceExplicit === true,
  });
  const add = await runAgentCli(
    execFileImpl,
    claudePath,
    ['mcp', 'add', '--scope', 'user', 'flow', '--', ...launchArgs],
    execOptions,
    platform,
  );
  if (add.ok) return { status: 'added', command };
  return {
    command,
    ...mcpAddFailure(add, 'The claude mcp add command failed.'),
  };
}

async function registerCodexMcp(options = {}) {
  const platform = options.platform || process.platform;
  const env = options.env || process.env;
  const appDataDir = options.appDataDir;
  const execFileImpl = options.execFileImpl || require('child_process').execFile;
  const command = installer.mcpCommandFor({
    agent: 'codex',
    appDataDir,
    env,
    platform,
    installDir: options.installDir,
    forceExplicit: options.forceExplicit === true,
  });

  const codexPath = findCodex(env, platform);
  if (!codexPath) {
    return { status: 'codex-missing', command };
  }
  if (!appDataDir || !fs.existsSync(installer.cliEntryPath(appDataDir))) {
    return { status: 'cli-missing', command };
  }

  const execOptions = mcpExecOptions(options);
  // `codex mcp get flow` exits non-zero when the server is not configured.
  const current = await runAgentCli(
    execFileImpl,
    codexPath,
    ['mcp', 'get', 'flow'],
    execOptions,
    platform,
  );
  if (current.ok) {
    return { status: 'already', command };
  }

  const launchArgs = installer.mcpLaunchArgs({
    appDataDir,
    env,
    platform,
    installDir: options.installDir,
    forceExplicit: options.forceExplicit === true,
  });
  const add = await runAgentCli(
    execFileImpl,
    codexPath,
    ['mcp', 'add', 'flow', '--', ...launchArgs],
    execOptions,
    platform,
  );
  if (add.ok) return { status: 'added', command };
  return {
    command,
    ...mcpAddFailure(add, 'The codex mcp add command failed.'),
  };
}

/**
 * The Flow entry in the Copilot CLI's user-level MCP config
 * (COPILOT_HOME/mcp-config.json, default ~/.copilot), or null when the file
 * is missing, unreadable, or does not define a flow server.
 */
function copilotFlowServer(env = process.env, platform = process.platform, homedir) {
  const home = installer.copilotHome(env, platform, homedir);
  try {
    const parsed = JSON.parse(
      fs.readFileSync(path.join(home, 'mcp-config.json'), 'utf8'),
    );
    const server = parsed && parsed.mcpServers && parsed.mcpServers.flow;
    return server && typeof server === 'object' ? server : null;
  } catch {
    return null;
  }
}

async function registerCopilotMcp(options = {}) {
  const platform = options.platform || process.platform;
  const env = options.env || process.env;
  const appDataDir = options.appDataDir;
  const execFileImpl = options.execFileImpl || require('child_process').execFile;
  const command = installer.mcpCommandFor({
    agent: 'copilot',
    appDataDir,
    env,
    platform,
    installDir: options.installDir,
    forceExplicit: options.forceExplicit === true,
  });

  const copilotPath = findCopilot(env, platform);
  if (!copilotPath) {
    return { status: 'copilot-missing', command };
  }
  if (!appDataDir || !fs.existsSync(installer.cliEntryPath(appDataDir))) {
    return { status: 'cli-missing', command };
  }

  const execOptions = mcpExecOptions(options);
  // `copilot mcp get flow` exits non-zero when the server is not configured.
  const current = await runAgentCli(
    execFileImpl,
    copilotPath,
    ['mcp', 'get', 'flow'],
    execOptions,
    platform,
  );
  if (current.ok) {
    return { status: 'already', command };
  }

  const launchArgs = installer.mcpLaunchArgs({
    appDataDir,
    env,
    platform,
    installDir: options.installDir,
    forceExplicit: options.forceExplicit === true,
  });
  const add = await runAgentCli(
    execFileImpl,
    copilotPath,
    ['mcp', 'add', 'flow', '--', ...launchArgs],
    execOptions,
    platform,
  );
  if (add.ok) return { status: 'added', command };
  return {
    command,
    ...mcpAddFailure(add, 'The copilot mcp add command failed.'),
  };
}

const AGENTS = [
  {
    id: 'claude',
    label: 'Claude Code',
    detail:
      'Writes the Flow skill and /flow-help command to the Claude configuration and registers the Flow MCP server (user scope).',
    fileNoun: 'skill',
    missingStatus: 'claude-missing',
    installFiles: (options) => installer.installClaudeIntegration(options),
    filesAreOurs: isFlowSkillFile,
    registerMcp: (options) => registerClaudeMcp(options),
    isConfigured: (options = {}) => {
      const home = installer.claudeHome(
        options.env || process.env,
        options.platform || process.platform,
        options.homedir,
      );
      return fs.existsSync(path.join(home, 'skills', 'flow', 'SKILL.md'));
    },
  },
  {
    id: 'codex',
    label: 'Codex CLI',
    detail:
      'Writes the /flow-help prompt to the Codex configuration and registers the Flow MCP server with the codex CLI.',
    fileNoun: 'prompt',
    missingStatus: 'codex-missing',
    installFiles: (options) => installer.installCodexIntegration(options),
    filesAreOurs: isFlowSkillFile,
    registerMcp: (options) => registerCodexMcp(options),
    isConfigured: (options = {}) => {
      const home = installer.codexHome(
        options.env || process.env,
        options.platform || process.platform,
        options.homedir,
      );
      return fs.existsSync(path.join(home, 'prompts', 'flow-help.md'));
    },
  },
  {
    // The Copilot CLI has no skill/prompt folder convention to write, so this
    // agent has no integration files; its whole integration is the MCP
    // registration (`copilot mcp add` writes ~/.copilot/mcp-config.json).
    id: 'copilot',
    label: 'GitHub Copilot CLI',
    detail:
      'Registers the Flow MCP server with the GitHub Copilot CLI (copilot mcp add, stored in ~/.copilot/mcp-config.json).',
    fileNoun: 'integration',
    missingStatus: 'copilot-missing',
    installFiles: () => ({ ok: true, files: [] }),
    filesAreOurs: isFlowSkillFile,
    registerMcp: (options) => registerCopilotMcp(options),
    isConfigured: (options = {}) => {
      const server = copilotFlowServer(
        options.env || process.env,
        options.platform || process.platform,
        options.homedir,
      );
      return Boolean(server && server.command);
    },
  },
];

function agentMeta(id) {
  return AGENTS.find((agent) => agent.id === id) || null;
}

function listAgents() {
  return AGENTS.map(({ id, label, detail }) => ({ id, label, detail }));
}

/** Keeps the known ids in registry order; unknown ids are dropped. */
function normalizeAgents(value) {
  const requested = Array.isArray(value) ? value : [];
  const picked = [
    ...new Set(AGENTS.filter((agent) => requested.includes(agent.id)).map((agent) => agent.id)),
  ];
  return picked.length > 0 ? picked : ['claude'];
}

async function setupAll(options = {}) {
  const platform = options.platform || process.platform;
  const env = options.env || process.env;
  const agentIds = normalizeAgents(options.agents);

  const cli = installer.installCli({
    extensionPath: options.extensionPath,
    appDataDir: options.appDataDir,
    env,
    platform,
    homedir: options.homedir,
    force: options.forceCli === true,
    version: options.version,
  });

  const integrations = {};
  for (const agentId of agentIds) {
    const agent = agentMeta(agentId);
    let install = agent.installFiles({
      env,
      platform,
      homedir: options.homedir,
      force: options.forceSkill === true,
    });
    let upgraded = false;
    if (!install.ok && install.conflict) {
      const ours = install.files.every(agent.filesAreOurs);
      if (ours) {
        install = agent.installFiles({
          env,
          platform,
          homedir: options.homedir,
          force: true,
        });
        upgraded = true;
      }
    }

    let mcp;
    if (cli.ok) {
      mcp = await agent.registerMcp({
        appDataDir: options.appDataDir,
        workspacePath: options.workspacePath,
        env,
        platform,
        execFileImpl: options.execFileImpl,
        installDir: cli.installDir,
        forceExplicit: Boolean(cli.shadowedBy),
      });
    } else {
      mcp = {
        status: 'cli-missing',
        command: installer.mcpCommandFor({
          agent: agentId,
          appDataDir: options.appDataDir,
          env,
          platform,
        }),
      };
    }

    integrations[agentId] = {
      ok: install.ok,
      conflict: Boolean(install.conflict),
      upgraded,
      install,
      mcp,
    };
  }

  return {
    ok: cli.ok && agentIds.every((agentId) => integrations[agentId].ok),
    cli,
    agents: agentIds,
    integrations,
    platform,
  };
}

function isSetupComplete(options = {}) {
  const platform = options.platform || process.platform;
  const env = options.env || process.env;
  const paths = installer.installPaths({ platform, env, homedir: options.homedir });
  const cliEntry = options.appDataDir
    ? installer.cliEntryPath(options.appDataDir)
    : null;
  const cliReady = Boolean(
    cliEntry && fs.existsSync(cliEntry) && fs.existsSync(paths.file),
  );
  const agents = {};
  for (const agent of AGENTS) {
    agents[agent.id] = agent.isConfigured({
      env,
      platform,
      homedir: options.homedir,
    });
  }
  return {
    cliReady,
    agents,
    complete: cliReady && Object.values(agents).some(Boolean),
  };
}

module.exports = {
  findClaude,
  findCodex,
  findCopilot,
  runAgentCli,
  registerClaudeMcp,
  registerCodexMcp,
  registerCopilotMcp,
  copilotFlowServer,
  setupAll,
  isSetupComplete,
  isFlowSkillFile,
  winQuote,
  listAgents,
  agentMeta,
};
