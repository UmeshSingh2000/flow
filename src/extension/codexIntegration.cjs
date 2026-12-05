'use strict';

/**
 * Codex CLI integration content for the VS Code extension setup.
 *
 * Codex has no skill folders like Claude Code. It loads custom prompts from
 * CODEX_HOME/prompts/*.md, and each file becomes a /<filename> slash command,
 * so the Flow helper installs as /flow-help. The MCP server itself is
 * registered in CODEX_HOME/config.toml by the codex CLI.
 *
 * The body matches the Claude /flow-help command on purpose: both assistants
 * should give the same answer for the same question.
 */

const claude = require('./claudeIntegration.cjs');

const FLOW_HELP_PROMPT = `${claude.FLOW_HELP_BODY}\n`;

module.exports = { FLOW_HELP_PROMPT };
