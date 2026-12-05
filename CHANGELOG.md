# Changelog

All notable changes to Flow are documented here. This file is the source for the
release notes shown by **Flow: Show Changelog** in VS Code and on the Marketplace
listing. Update it when you cut a release; `vsce` packages it into every
extension build.

## [Unreleased]

### Added

- **Flow: Set Up Everything** now asks which assistants to connect and supports
  Codex CLI alongside Claude Code. Codex setup writes the `/flow-help` prompt to
  the Codex configuration and registers the Flow MCP server with `codex mcp add`.
  **Flow: Clean** removes the Codex registration and prompt too.
- GitHub Copilot CLI support in the same setup flow: it registers the Flow MCP
  server with `copilot mcp add` (stored in `~/.copilot/mcp-config.json`) and
  **Flow: Clean** removes it again.

### Changed

- The setup command is renamed from "Flow: Set Up Everything (CLI + Claude)" to
  "Flow: Set Up Everything" because it is no longer Claude-specific.

## [0.4.5] — 2026-12-05

- Share viewers can send comments on nodes. The owner receives a notification and can open Sharing to read comments and navigate to the node. Comments remain available while the owner’s Flow window is open.

## [0.4.4] — 2026-12-05

- Project search now finds text in Markdown, detail fields and linked file paths alongside node names and IDs. The sidebar and Reader share a query across views, including in read-only shares. Result snippets show where a term matched, and Reader scrolls to matching rendered text.

## [0.4.3] — 2026-12-05

- The read-only share page now shows its five view tabs on a dedicated row beneath the project title. On narrow screens, the **Structure** button opens the project tree.

## [0.4.2] — 2026-12-05

- **Flow: Clean** uninstalls the VS Code extension and removes its CLI, Claude skill, help command and user-level MCP registration. The warning lets you keep or delete Flow data and optionally back it up before either action.
- LAN guests can switch among Canvas, Table, Board, Docs and Reader while the host edits the shared project. All five guest views are read-only.
- Guests on a read-only LAN share can expand a node’s Markdown, copy its original source and press Escape to return to the selected node. Copying on plain HTTP uses a browser clipboard fallback and reports success or failure.

## [0.4.1] — 2026-12-01

### Added

- Redesigned project switcher in the sidebar: a styled dropdown that shows each
  project's node count and last-updated date, with keyboard navigation and
  dark-theme support.
- The selected AI model is saved immediately when chosen, so it persists across
  app restarts without submitting the settings form.
- **Flow: Show Changelog** command that opens the changelog inside VS Code with
  the built-in Markdown preview.
- **What's new** entry in Settings (VS Code) that renders the changelog directly
  inside the Flow UI as a full-screen sheet.
- Reader displays each documentation node as a searchable page with heading navigation and an edit action. The workspace sidebar starts collapsed.
- A separate Testing workspace in VS Code supports manual case creation, status filtering and a revision-specific run history with expected and actual Markdown results.
- Five local MCP tools let Claude manage cases, perform Android UI actions with ADB and record passed, failed or blocked runs. The testing skill instructs Claude to keep the tested repository read-only and hand dangerous steps to the user.
- **Edit case** lets you revise a test while preserving previous runs and their expected results. **Delete case** shows how many runs will be removed and asks for confirmation.
- The case editor and Flow MCP now accept optional Android setup details, including the app package and build, starting screen, device configuration, preconditions, test data, UI selectors, and cleanup steps. Each run keeps a snapshot of the setup it tested.
- Added plain-text example prompts to the Testing sidebar for creating and running the same Android case with Claude.

### Changed

- Updated the website, user guide and project requirements to cover Reader and the Testing workspace.

### Fixed

- The changelog now loads on case-sensitive systems: `vsce` installs the packaged
  file as `changelog.md` while the repository keeps `CHANGELOG.md`, so the
  extension matches either name when looking it up.
- Manual Save opens the persisted case, and Cancel closes the draft while a reply is pending. Testing detects an older extension host and prompts for a VS Code window reload.

## [0.4.0] — 2026-11-30

### Changed

- README and project requirements updated to reflect the shipped product; CLI and
  MCP documentation expanded with new prompting techniques and plan styles.

## [0.3.0] — 2026-11-29

### Added

- Documentation freshness (source-file hash baselines) groundwork with tests.
- Public website structure with the source-review example and view switcher.

## [0.2.9] — 2026-11-29

### Added

- Quick Access: a Flow action in the VS Code editor title bar that opens the
  matching node and copies a self-contained Claude Code prompt.
- AI summary and chat for nodes, with node ID copy actions and source-file links
  in the properties panel.
- Guest canvas, properties, and tree components for read-only LAN sharing, plus a
  sharing indicator in the canvas header.
- Flow icon and a comprehensive test suite for installer, layout, operations,
  protocol, and setup commands.

## [0.1.1] — 2026-11-21

### Fixed

- Package name and publisher details clarified in the extension manifest.

## [0.1.0] — 2026-11-21

### Added

- Initial release: visual canvas with node editing, cross-branch connections, and
  the Canvas, Table, Board, and Docs views.
- Image attachments on nodes, a guided first-run tour, and light/dark themes.
- VS Code extension scaffold with the webview editor.
