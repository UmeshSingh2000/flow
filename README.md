# Flow

Flow is an offline-first visual project documentation app. Build a project map from
nodes, hierarchical parent-child relationships, and explicit connections that can
cross branches. The tree, canvas, and alternate views all represent the same project
data.

Open the [browser editor](https://flow-blush-two.vercel.app/app/) to create a map
without installing anything, or launch the compact editor on the landing page.
Both use the same editor as the VS Code extension. Browser projects stay in
that browser’s IndexedDB. To move a map into VS Code, export and import a JSON
backup. Install the extension for workspace source checks, local Git history,
CLI/MCP tools, Android testing, and read-only LAN sharing.

[Website](https://flow-blush-two.vercel.app/) · [Documentation](https://flow-blush-two.vercel.app/docs/) · [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=UmeshSingh.flow-docs)

## Run the landing page

```bash
npm install
npm run dev        # http://localhost:5173
```

Edit `website/index.html` and `website/landing.css` for the public site.
The user guide lives in `website/docs/index.html` and is served at `/docs/`.
The homepage includes an interactive source-review example, a Canvas/Table/Board/Docs/Reader
view switcher, and a Claude Code skill and MCP walkthrough. GSAP animations
respect reduced-motion preferences. The full browser editor is served at
`/app/`; the embedded editor loads on demand.
The website build writes to `dist/`. The extension build uses the root
`index.html` and writes the editor to `.flow-extension/webview/`.

Other useful scripts:

```bash
npm run typecheck  # tsc --noEmit
npm run build      # typecheck + production bundle
npm test           # core, protocol, CLI, and share-server tests
npm run preview    # serve the production build
```

## VS Code extension

Install Flow from the VS Code Marketplace, or build and install a local copy from this checkout:

```bash
npm run package
```

This builds the webview assets, creates `flow-<version>.vsix`, and installs it. In your workspace window, run
**Developer: Reload Window** to activate the new extension host. If your VS Code executable is not named `code`, set
`VSCODE_EXECUTABLE` before running the command. After installation, run **Flow: Open**
from the Command Palette. For extension development, build the assets and launch a
development window instead:

```bash
npm run build:extension
code --extensionDevelopmentPath=. --new-window
```

The extension uses VS Code's theme until a Flow theme is explicitly chosen, then
remembers that choice in extension state.

### Package and share

- `npm run package` builds and installs the extension locally. Reload the workspace window after installation.
- `npx @vscode/vsce package` creates a shareable `flow-<version>.vsix`.
- Other users install it with `code --install-extension flow-<version>.vsix`, or
  from the Marketplace after publishing with
  `npx @vscode/vsce publish -p <PAT>`.
- Release notes live in [`CHANGELOG.md`](./CHANGELOG.md) at the repository root.
  `vsce` packages it into every build, and **Flow: Show Changelog** opens it
  inside VS Code. Update the changelog when you cut a release.
- The terminal CLI and the assistant integrations (Claude Code, Codex CLI,
  GitHub Copilot CLI) are installed from inside the extension with
  **Flow: Set Up Everything**, so users do not need to clone this repository.
  The individual installer commands remain available.

### Quick Access from the editor

When the active file is listed in a Flow node's provenance, a Flow action appears in
the VS Code editor title bar. A **Flow** button in the bottom-right status bar runs
the same action, so you do not need the Command Palette. The command is also available
as **Flow: Open Documentation for Active File** in the Command Palette. Click any of
them to:

1. Open the matching documentation node in Flow.
2. Generate a ready-to-paste Claude Code prompt containing the node's full Markdown
   documentation, its related source files, and the file you are editing.
3. Copy that prompt to the clipboard.

If several nodes reference the same file, Flow asks which documentation to use.

The extension host keeps a cached file-to-node index, so the action works while the
Flow panel is closed. The index is derived from the workspace-linked project and is
refreshed whenever the panel is open and the project changes. Open Flow once in a
workspace to build the index initially. Quick Access is limited to the workspace
folder linked to Flow; multi-root workspaces index only that folder.

### Explore a connection

Suppose Checkout calls Payments. In the browser or VS Code canvas:

- Select **Checkout → Focus mode** to follow its children and outgoing links
  through every level. Other nodes and edges fade into the background. Select
  another node to shift focus or choose **Exit focus**.
- Select **Payments → Show impact** to see Checkout as a caller. Impact follows
  explicit links in either direction and shows their relationship labels. Enable
  **Include second-degree connections** to go one step further, or choose
  **Fit affected nodes** to frame the result. Related source paths can be opened
  in the linked VS Code workspace.

### Documentation freshness

In the linked VS Code project, open a node’s **Properties → Source files** to see
how its linked files compare with the saved versions at creation or last review.
New CLI/MCP nodes get a baseline when all their sources can be read. For an
existing node showing **No baseline**, inspect its sources and select **Mark reviewed**.
Flow stores SHA-256 hashes alongside the node, including in project backups.

Flow checks saved files when the linked project opens and after editor saves.
Use **Check sources** after an external edit, rename, deletion, or branch switch.
Changed nodes show **Needs review** in the tree and canvas. Open each changed
file, update the documentation if needed, and select **Mark reviewed** to accept
the current versions. For a moved file, **Repair link** updates its source-list
entry using a workspace-relative path. Missing files, inaccessible paths, and
files larger than 16 MiB cannot be marked reviewed.

### Local Git history for documentation

The VS Code extension records each project's saved documentation in a private Git
repository under Flow's application-data directory, at
`document-history/<project-key>/.git`. Git 2.28 or later must be on PATH.
Flow opens a history for existing projects when it loads their database and
records changes after successful autosaves. The tracked `project.json` is a
Flow backup including nodes, Markdown, connections, images and review baselines.
Deletion records a commit and preserves earlier versions. No remote is configured
and Flow never pushes. The live database is VS Code webview IndexedDB, managed by
the editor. Flow versions portable snapshots outside the source workspace.

Commit titles describe the saved changes, such as a node rename, an edited
Markdown field, or a new connection. Flow derives the titles locally from the
snapshots. Older generic save messages get descriptive titles in the history
viewer without rewriting Git commits.

Open **History** in the project header to browse revisions. Select a commit to see
**Changes if restored**, a comparison against your current project. **Restore
selected revision** restores the whole map and records a new checkpoint. The
intervening revisions remain available.

Run **Flow: Open Documentation History Folder** for the workspace-linked project.
From a terminal in that folder, inspect changes or recover a snapshot:

```bash
git --git-dir=.git log --oneline
git --git-dir=.git show HEAD
git --git-dir=.git show <commit>:project.json > recovered.json
```

Replace `<commit>` with a revision containing the project, then import
`recovered.json` using Flow's backup import. Normal editing continues if
Git is unavailable, with a warning from the extension.

## Terminal control and workspace linking

This feature is VS Code-only. A terminal process cannot reach the webview's local
database, so the extension host owns a small command channel and the CLI talks to it.
Nothing is written to the repository: all shared state lives under the per-user Flow
application-data directory (`~/.local/share/flow` on Linux, `~/Library/Application
Support/flow` on macOS, `%LOCALAPPDATA%\flow` on Windows).

Rebuild and reinstall the extension (`npm run package`) before using the CLI so the
extension host includes the command channel.

### Updating the CLI and MCP tools

The MCP registration points at the stable CLI copy in Flow's app-data directory, not
at the extension bundle. When a new extension version activates, the host refreshes
that copy automatically — users never re-run `claude mcp add` (or the Codex /
Copilot equivalent) after an update. Flow shows a notice at the bottom of the
sidebar when the tools changed; the only manual step is restarting the assistant
(Claude Code, Codex CLI, Copilot CLI, or Copilot Chat), because an
already-running MCP session keeps the old code in memory. The notice lists the
new version and can be dismissed.

### One-click setup

After installing the extension, open the Command Palette and run
**Flow: Set Up Everything**. It:

1. asks which assistants to connect; Claude Code, Codex CLI, and the GitHub
   Copilot CLI are listed and pre-selected, and you can pick any combination;
2. installs the `flow` launcher and reports Node.js / `PATH` requirements;
3. installs each selected assistant's integration files — the Claude skill and
   `/flow-help` command in `~/.claude`, or the `/flow-help` prompt in
   `~/.codex` (the Copilot CLI has no integration files; its integration is the
   MCP registration below);
4. registers the MCP server with the official `claude mcp add --scope user`,
   `codex mcp add`, or `copilot mcp add` command when that assistant's CLI is
   available;
5. opens Flow and links the current workspace.

The first time you run **Flow: Open** in a workspace, Flow offers this setup once.
It never writes to the repository. It writes only to Flow's app-data directory,
`~/.claude` / `~/.codex` / `~/.copilot`, and the terminal launcher, and it runs
only the fixed `claude mcp list` / `claude mcp add`, `codex mcp get` /
`codex mcp add`, and `copilot mcp get` / `copilot mcp add` commands. The
extension itself must be installed first (Marketplace or `.vsix`); that step
cannot be automated from inside the extension.

If a different `flow` command or non-Flow assistant files already exist, setup
skips that piece and reports it instead of overwriting. If an assistant CLI is
not on `PATH`, it shows and copies the registration command.

### Install the CLI manually

The one-click command above does this. To install only the CLI, run
**Flow: Install Terminal CLI** from the Command Palette.

It:

- writes a `flow` launcher to `~/.local/bin` (Linux/macOS) or
  `%LOCALAPPDATA%\flow\bin` (Windows), or to `FLOW_CLI_DIR` if set;
- copies the CLI into Flow's app-data directory so extension updates do not
  break the installed command;
- reports whether Node.js and the install directory are on `PATH`.

Open a new terminal and run `flow status`. The CLI requires **Node.js 20+**;
VS Code's bundled Node is not exposed on `PATH`. For development,
`npm link` from this repository still works.

### Workspace linking

Open a folder in VS Code, then run **Flow: Open**. On the first open, Flow creates a
project named after the folder and links it to that workspace; later opens select the
same project. To link an existing project instead, select it in Flow and run **Flow:
Link Workspace to Active Project** (or `flow link`).

The mapping is stored in `workspaces.json` in Flow's app-data directory, keyed by the
workspace path. It is per user and per machine, and it never touches the repository.

### CLI

```bash
flow status                         # linked project, counts, storage state
flow list --type module             # tree of nodes with external keys and ids
flow get module/auth --json         # one node with Markdown and connections
flow get n_0123abcd-... --json      # the same lookup by stable node id
flow apply plan.json --dry-run      # validate and preview a batch
flow apply plan.json                # apply atomically
flow open                           # open/reveal the Flow panel
flow result <id> --wait             # result of a plan queued while Flow was closed
```

`apply` exits `3` when the request was queued because VS Code/Flow was not running;
it is applied the next time the extension starts. Files are read (`plan.json`) but
never written. A plan is all-or-nothing and idempotent: nodes are matched by
`externalKey`, so re-running a plan updates instead of duplicating.

Before a real (non-dry-run) apply, the extension writes a portable backup of the
project to `<appdata>/backups/`. It keeps the 10 most recent files, subject to a
200 MB total cap. The backup path is printed with the result; restore it through the
normal import flow.

```json
{
  "provenance": { "tool": "claude-code", "sourceFiles": ["src/auth/session.ts"] },
  "ops": [
    {
      "op": "upsert-node",
      "key": "module/auth",
      "type": "module",
      "title": "Auth",
      "parent": "@root",
      "markdown": "## Purpose\n..."
    },
    {
      "op": "connect",
      "source": "module/auth",
      "target": "module/database",
      "type": "depends-on"
    }
  ]
}
```

Operations: `upsert-node`, `update-node`, `reparent-node`, `connect`. There is no
delete operation. `parent` accepts an external key, a node id, or `@root`.

### Assistant integrations (MCP)

The [Claude Code setup guide](https://flow-blush-two.vercel.app/docs/#claude) includes a first-run prompt and troubleshooting steps.

The one-click setup does this automatically. To do it manually:

1. Run **Flow: Install Terminal CLI**.
2. Run **Flow: Install Claude Integration**. This writes the Flow skill and
   `/flow-help` command to `~/.claude` (or `CLAUDE_CONFIG_DIR`) and shows the
   exact MCP command. It does not modify `~/.claude.json` or any repository.
3. Restart Claude Code.
4. Register the server (user scope works from every repository):

```bash
claude mcp add --scope user flow -- flow mcp
```

If `flow` is not on `PATH`, use the `node "<appdata>/tools/cli/flow.mjs" mcp`
variant that the integration command prints. The CLI-only path is also
available:

```bash
flow install-skill
```

For documentation, the server exposes `flow_status`, `flow_list_nodes`, `flow_get_node`, and
`flow_apply_plan` (dry-run by default) over stdio. An apply response includes
`createdNodes` with the stable `nodeId` of every node the plan created, so an agent
can immediately read or reference new nodes by id. `flow_get_node` accepts either
`nodeId` (the stable id shown on every node card) or an external `key`:

```json
{ "nodeId": "n_0123abcd-..." }
```

Click a node's id on the canvas or copy it from **Properties → Node ID**; node ids
also appear in `flow list --json` and the MCP list response.

When MCP-generated Markdown quotes repository code, annotate the code fence with the
file and line range:

````markdown
```ts file=src/auth/session.ts lines=24-38
const session = createSession(user);
```
````

The Markdown preview shows the path and range as a link. Clicking it opens the file in
VS Code and selects those lines. Files listed in the plan's `sourceFiles` appear under
**Properties → Source files** with the same behavior. Paths are resolved inside the
linked workspace, so Markdown cannot open files outside it.

Restart Claude Code after registration. Run `/mcp` to confirm the `flow` server
is connected and `/flow-help` to list the terminal commands.

#### Other assistants

The same server works with any MCP client. The one-click setup registers it
automatically; to register manually:

```bash
codex mcp add flow -- flow mcp        # Codex CLI (~/.codex/config.toml)
copilot mcp add flow -- flow mcp      # GitHub Copilot CLI (~/.copilot/mcp-config.json)
code --add-mcp '{"name":"flow","command":"flow","args":["mcp"]}'   # Copilot Chat in VS Code (user mcp.json)
```

Restart the assistant afterwards and confirm the connection (`codex mcp list`,
`copilot mcp list`, or **MCP: List Servers** in VS Code). The Codex integration
also writes a `/flow-help` prompt via **Flow: Set Up Everything**; the Copilot
CLI and Copilot Chat integrations are registration only.

### Safety

- The command channel is a Unix socket or Windows named pipe inside Flow's app-data
  directory (mode `0700`/`0600`), not a network listener.
- Requests are validated, capped by size and operation count, and applied through the
  same domain validation as the UI.
- The CLI and extension never call a shell, never delete project data, and never write
  to the workspace.
- If Flow is closed, writes are queued in the app-data directory, not in the repo.
- Every real apply first writes a portable backup under `<appdata>/backups/`.

## Local Android testing with Claude

Open a folder in VS Code, run **Flow: Open**, and switch from **Documentation** to **Testing**. Select **New test case** to enter a title, steps and expected result, or use the Flow MCP connection in Claude Code. The Testing sidebar includes these example prompts.

1. **Create a case.** “In Flow Testing, create a case called Open Settings. Start on the home screen, tap Settings, and expect the Settings screen to appear.”
2. **Run the case.** “Run the Open Settings case on my connected Android device. Record what appeared after each step and mark the case passed, failed, or blocked in Flow.”

Cases can also specify the app package and build, starting screen, device and Android configuration, preconditions, test data, UI selectors and cleanup. Each run keeps the setup from its tested revision.

Install the app on an authorized USB device or local Android emulator and put `adb` on the MCP process’s PATH. Claude can list devices, launch the app, inspect the UI hierarchy, tap, swipe, enter text and press Back. Select the case to see the device, time, tested revision and Markdown observations for each run.

The testing tools are `flow_upsert_test_case`, `flow_list_test_cases`, `flow_get_test_case`, `flow_android_action` and `flow_record_test_result`. Flow stores cases under `testing/<workspace-key>/` in local app data, outside documentation backups and LAN shares. Tool results are visible to your Claude client. The testing skill directs Claude to treat the repository as read-only, avoid Git pushes, and ask you to perform dangerous commands or irreversible device actions yourself.

If Testing times out after an update, run **Developer: Reload Window** and reopen Flow. Restart Claude Code to discover updated tools.

## Features

| Area | Features |
|---|---|
| Projects | Create, rename, switch, and delete projects; project deletion requires confirmation. Each project has a protected root node and optional description. |
| Nodes and hierarchy | Create nodes at the root or as children, edit their title/type/description, drag them on the canvas, duplicate them, and re-parent them. Every node shows its stable ID on the card and in Properties; click or copy it to use with the CLI/MCP. Nest to any depth; the tree supports expand/collapse and project search. Deletion explains descendant handling and requires confirmation; deleted nodes, connections, and projects can be undone for 10 seconds from the toast. |
| Documentation | Eight structured fields (purpose, inputs, outputs, preconditions, behavior, success/failure result, notes), a description, and per-node Markdown with a rendered preview and full-screen Write/Preview editor. Code fences annotated with a repository file and line range become links that open the file in VS Code and select those lines. |
| Testing (VS Code) | Create local cases, filter by title, key or status, and compare expected and actual results across Android test runs. |
| Images | Attach up to six images to a node through the properties panel or by dropping files on a node. Dropping onto empty canvas creates a node named after the image. Cards show thumbnails; select one to open the full-screen viewer. |
| Connections | Connect any two nodes—including across branches—by dragging between handles. Drop a connector on empty canvas to create a connected node. Connections can have a relationship type and label; select or hover one to remove it. Self-connections and duplicate connections of the same type are rejected. |
| Views | Switch between the interactive **Canvas**, sortable **Table**, type-grouped **Board**, project-wide **Docs**, and page-by-page **Reader** views. Reader includes page search, heading navigation, and Markdown editing. Selecting nodes is synchronized; double-click an item in Table, Board, or Docs to locate it on the canvas. |
| Canvas | Pan, zoom, fit-to-view, use the minimap and dotted grid, drag nodes, and select nodes or connections. Selecting a tree item selects and centres that node on the canvas. |
| Command palette | Open **Commands** or press `Ctrl+K` (Windows/Linux) or `⌘K` (macOS) to search commands and nodes, create or edit items, connect nodes, switch views and themes, navigate, and manage backups. |
| Appearance and layout | Light and dark themes; collapse the sidebar and let the canvas reclaim space when the properties panel is closed. |
| Persistence and portability | Autosave with a 400 ms debounce to IndexedDB, visible save status, and a warning if only the in-memory fallback is available. Export a project or workspace as versioned JSON and import validated backups without overwriting existing projects. |
| Guided tour | A restartable first-run tour guides users through project creation, nodes, documentation, connections, canvas navigation, and backups. Replay it from Settings or the command palette. |
| Read-only sharing | In the VS Code extension, password-gated local-network sharing lets guests view the active project and see updates without an account or cloud service. |
| Terminal and AI control | In the VS Code extension, a workspace links to one project automatically. The `flow` CLI and an MCP server can read nodes and apply validated, atomic documentation plans; generated nodes record provenance. |
| Editor Quick Access | In VS Code, opening a file referenced by a Flow node shows a Flow action in the editor title bar. It opens the node and copies a self-contained Claude Code prompt with the documentation, related source files, and the open file. Multiple matching nodes prompt for a choice. The host caches the index so it works with the Flow panel closed. |
| Offline use | Editing uses local project data and requires no account, backend, or remote API. The installed extension includes the editor assets. |

Keyboard: `Delete`/`Backspace` deletes the selected connection or asks to confirm
selected-node deletion. `Escape` clears selection and closes dialogs. The command
palette is available with `Ctrl+K` or `⌘K`.

## Search a project

Type a term such as `retryPayment` or `src/payments.ts` in **Search this project**. Flow searches the current map’s titles, node IDs, external keys, types, descriptions, Markdown, detail fields and linked source paths. Results include a snippet for matches outside the title. Searching a path uses the saved link and does not read the source file.

The sidebar and Reader share the same query. Switch to Table, Board or Docs to see the matching nodes in that view. Reader scrolls to the first matching passage when the text appears in the rendered Markdown. Clear the search to see the whole project again. Read-only guests have the same search, and the editor command palette uses the same matching rules for node results.

## Read-only local-network sharing

LAN sharing is available only in the VS Code extension, whose extension host can accept
incoming connections. It serves a read-only view over the local network; the browser
web app alone cannot host a share.

1. Open Flow in VS Code (**Flow: Open**).
2. Open the project menu (⋯) beside the project name and choose **Share read-only...**.
3. Leave the password blank to generate one, or enter a password, then start sharing.
4. Give the guest the link and password. They open the link in a browser on the same
   network and enter the password.

Guests can switch between **Canvas**, **Table**, **Board**, **Docs**, and **Reader** independently of the host. All five show the same live, read-only project. In Canvas, guests can pan and zoom, select nodes and connections, read documentation and Markdown,
and open images. In a node’s **Markdown** section, choose **Expand** for a larger
preview. **Copy source** copies the original Markdown, including headings and code
fences. Press **Escape** to close the preview and keep the node selected. The server exposes only
a password-protected comment endpoint. Select a node and choose **Comment on node** to send feedback to the owner. Open **Sharing** to read comments and navigate to their nodes. Comments stay in the owner’s Flow window until it closes and are not part of backups. The guest view refreshes automatically, generally within five
seconds. A **Sharing** indicator in the canvas header reopens the share controls.

The share stops when it is stopped manually, the shared project is switched or deleted,
VS Code closes, or the four-hour lifetime expires. Snapshots are held in extension-host
memory, not in a database; guest project content is not saved on the guest device.

Sharing uses **plain HTTP**: the password gates access but does not encrypt project
content. Share only on a network you trust. Firewalls or Wi-Fi client isolation may
prevent guests from reaching the host. For a local test, open the generated link in a
browser on the same machine; if the selected LAN address is unreachable (for example,
with a VPN or multiple adapters), try replacing its host with `127.0.0.1`, keeping the
port and `/s/<id>` path.

## Clean and uninstall Flow

Run **Flow: Clean** from the VS Code Command Palette. Close other Flow windows first. The warning offers **Keep Data** and **Delete Data**, each with a backup option. Canceling the warning or the backup folder picker leaves the installation in place.

Cleanup removes the extension, its terminal CLI, and its user-level assistant integrations: the Claude MCP server, skill and help command, the Codex MCP registration and `/flow-help` prompt, and the Copilot MCP registration. **Keep Data** preserves the editor’s project database and Flow’s workspace links, documentation history, test cases and saved backups. **Delete Data** removes them. A requested backup is written first to a new folder in the location you choose. Import its `projects.flow.json` in Flow to restore projects. The folder also contains the workspace links, history, test cases and saved backups that existed at cleanup. These files are separate from the project JSON. If the backup fails, cleanup stops before removal.

## Data and backups

Projects are stored locally in IndexedDB (`flow-workspace`, with `projects` and `meta`
stores). Saves are debounced by 400 ms and flushed when the page is hidden or closed.
The status indicator reports **Saving...**, **Saved on this device**, or **Save failed**.
If IndexedDB is unavailable, Flow uses a visibly marked in-memory fallback; data in
that fallback is not persistent, so export a backup before closing the app.

In the VS Code extension, **Settings → Open data folder** (or **Flow: Open Data
Folder** in the Command Palette) opens Flow's application-data directory in the OS file
manager. That directory holds workspace links, queued terminal commands, and pre-apply
backups. Project documents themselves remain in the editor's webview IndexedDB, so use
**Export all projects** for a portable copy. A browser cannot open its IndexedDB
storage folder; the web app explains this in Settings and offers the same export.
**Settings → DATA** also reports the estimated total storage Flow uses on the device.

Backups are versioned JSON and can contain one project or the whole workspace. Import
validates the file before applying it and reports malformed JSON, unsupported versions,
missing nodes, broken parent references, hierarchy cycles, duplicate IDs, self-links,
and duplicate edges. Existing projects are not overwritten: an imported project whose
ID already exists is assigned a fresh identity.

Images travel with backups as inline data URLs. Flow scales images to a 1400 px longest
edge and re-encodes them as WebP (JPEG fallback); small animated GIFs pass through.
Source files over 12 MB are refused, and import rejects payloads above approximately
3 MB per image.

## Architecture

```text
src/
  core/            framework-independent domain and validation
    types.ts       project, node, connection, and workspace models
    graph.ts       graph operations: create, move, connect, delete, duplicate
    operations.ts  validated, atomic terminal/MCP plans (upsert/update/connect)
    validation.ts  versioned backup parsing and reference/cycle checks
    id.ts          stable ID generation
  storage/         persistence boundary
    repository.ts  StorageAdapter interface
    indexeddb.ts   browser persistence adapter
    memory.ts      visible, non-persistent fallback
  state/           Zustand stores, actions, autosave, guide and sharing state
  ui/              React editor, React Flow canvas, properties, tree and views
    Shared*.tsx    read-only guest experience for LAN shares
    shareBridge.ts webview-to-extension messages for sharing
    vscodeBridge.ts theme, command, and host integration for VS Code
  extension/
    extension.cjs    VS Code webview host, workspace link, message routing
    shareServer.cjs  password-gated, read-only LAN HTTP server
    protocol.cjs     app-data paths, workspace keys, request validation
    commandServer.cjs Unix-socket/named-pipe command channel and offline queue
cli/
  flow.mjs         terminal CLI, MCP server, Claude skill installer

tests/
  operations.test.cjs    plan validation, atomicity, idempotency
  protocol.test.cjs      paths, workspace keys, request validation
  commandServer.test.cjs socket routing, workspace isolation, queue drain
  cli.test.cjs           help, queueing, install-skill, MCP initialize
  shareServer.test.cjs   share server authentication and lifecycle tests
```

The data flow is UI → store → pure core operations → `StorageAdapter`. The terminal
path is CLI/MCP → extension host → webview store → the same core operations and
storage. UI components do not write to storage directly, and the core does not depend
on React or browser APIs. The same editor UI is bundled into the VS Code webview; the
extension host separately runs the LAN share server and the command channel.

## Current limitations

- Browser persistence uses IndexedDB, not SQLite-WASM with OPFS. The storage interface
  keeps the persistence implementation replaceable, but IndexedDB is the current
  authoritative browser store.
- Descendant collapse is available in the project tree, not on the canvas.
- The editor is desktop-first; the properties panel is hidden on narrow screens.
- Terminal control is VS Code-only. The web build has no command channel.
- Multi-root workspaces link only the first folder. Workspace links are per user and
  per machine, so cloning a repository elsewhere does not share the link.
- Quick Access uses a host-side cache of the workspace-linked project. The cache is
  built and refreshed while the Flow panel is open; opening Flow once per workspace is
  required before the editor action appears. Only files in the linked folder are
  matched.
- Plans cannot delete nodes or projects; deletion stays a deliberate UI action.
- MCP calls require Flow to be running. The CLI can queue plans while it is closed.
- There is no file-hash manifest yet, so an agent should use `flow list` / `flow get`
  to scope updates instead of trusting every node to be current.
- The terminal CLI and MCP server require Node.js 20 or newer on `PATH`.
- One-click setup can register MCP automatically only when the matching
  assistant CLI (`claude`, `codex`, or `copilot`) is on the extension host's
  `PATH`; otherwise it shows the command to copy.
- PATH changes take effect in a new terminal, not one that is already open.
- Docs are stored per VS Code profile and machine. Move them with export/import;
  project links do not transfer.

See [`flow-project-requirements.md`](./flow-project-requirements.md) for the product
requirements and intended boundaries.
