# Flow — Project Requirements

**Document type:** Product Requirements / Initial Software Requirements Specification  
**Product:** Flow  
**Scope:** Current product requirements

**Editor platforms:** Browser and Visual Studio Code webview

**Public website:** Product introduction, documentation, and browser editor

---

## 1. Product overview

Flow is an offline-first visual project documentation application. It allows developers to manually describe an application or software project as a collection of nodes, add detailed information to each node, and connect nodes to represent hierarchy, relationships, and execution or dependency flows.

The main interface is a large visual canvas. Users create nodes, connect them, arrange them, and explore the resulting project map. Selecting a node opens its details for editing. The canvas updates as the user changes the structure.

Flow is intended to help developers understand a project from its highest-level areas down to individual features and low-level steps. It is a documentation and mapping tool; it does not initially inspect source code or generate documentation automatically.

All core functionality must work offline after the application has been loaded and installed or cached. Project data is stored locally on the user's device. No account, backend service, or internet connection is required for normal use.

## 2. Product vision

Provide one clear visual place where developers can manually build and maintain a structured map of a software project, from the overall project down to individual features and their connections.

**Product principle:** The structured project data is the source of truth. The flowchart is a visual representation of that data, not a separate diagram that must be maintained independently.

## 3. Goals

1. Let a user create and manage one or more local projects.
2. Let a user create nodes at different levels of detail.
3. Let a user establish parent-child hierarchy between nodes.
4. Let a user connect any relevant nodes, including nodes in different branches or at the project level.
5. Present the structure and relationships as an interactive, dynamically updated graph.
6. Let a user document each node with useful descriptive information.
7. Save all changes locally and automatically.
8. Allow users to back up, export, and restore their project data.
9. Keep the core domain logic and data format shared by the browser editor and VS Code extension.

## 4. Non-goals for the first release

The initial web MVP will not include:

- AI-generated documentation or code analysis. (Optional AI summary and chat are covered by §7.18.)
- Cloud storage, account registration, or cloud synchronization.
- Real-time multi-user collaboration, simultaneous editing, comments, or permissions.
  Read-only sharing over the local network is defined separately in §7.11.
- Backend APIs or a hosted database requirement.
- Automatic source-code scanning or repository indexing.
- Task management, sprint planning, issue tracking, or project execution tracking.
- Billing, subscriptions, or analytics accounts.

## 5. Target users and primary use cases

### Target users

- Software developers documenting applications they build or maintain.
- Individual developers who want a visual overview of a codebase's features.
- Small development teams who want to create project maps locally before any collaboration capability exists.

### Primary use cases

- Create a project and add its top-level areas or modules.
- Expand a module into features, sub-features, and detailed steps.
- Connect separate branches to show dependencies or cross-feature relationships.
- Document inputs, outputs, behavior, conditions, and related features.
- Select and edit nodes directly from the canvas or project tree.
- Navigate a large project map using zoom, pan, search, and collapse/expand controls.
- Close the application and reopen it with the project unchanged.
- Export a project as a backup and import it on the same or another supported device.

## 6. Core terminology

| Term | Meaning |
|---|---|
| Workspace | The local Flow environment containing the user's projects. |
| Project | A top-level container for one documented application or system. |
| Node | An item represented on the canvas. A node may represent a project area, module, feature, sub-feature, process, decision, or other documented item. |
| Parent-child relationship | A hierarchical relationship used to organize nodes into levels. A child belongs to one parent in the initial model. |
| Connection / edge | A relationship drawn between two nodes. Connections may cross hierarchy branches and are not limited to parent-child relationships. |
| Canvas | The interactive visual area where nodes and their connections are displayed. |
| Node details | The editable documentation associated with a node. |

**Important model distinction:** A node's place in the hierarchy and its connections to other nodes are separate concepts. A node can have one parent in the hierarchy while also having multiple incoming and outgoing connections to other nodes.

## 7. Functional requirements

Priority definitions: **MUST** = required for MVP; **SHOULD** = strongly recommended for MVP; **FUTURE** = outside the initial release.

### 7.1 Project management

- **FR-PROJ-01 — MUST:** The user must be able to create a project with a name.
- **FR-PROJ-02 — MUST:** The user must be able to rename a project.
- **FR-PROJ-03 — MUST:** The user must be able to open and switch between locally stored projects.
- **FR-PROJ-04 — MUST:** The user must be able to delete a project after a confirmation step.
- **FR-PROJ-05 — SHOULD:** A project may include a short description and optional metadata such as creation and last-modified dates.
- **FR-PROJ-06 — MUST:** A newly created project must have a clear root or starting point for its project map.

### 7.2 Node management

- **FR-NODE-01 — MUST:** The user must be able to create a node on the canvas.
- **FR-NODE-02 — MUST:** The user must be able to add a child node from a selected node.
- **FR-NODE-03 — MUST:** The user must be able to edit a node's title and description.
- **FR-NODE-04 — MUST:** The user must be able to move nodes around the canvas.
- **FR-NODE-05 — MUST:** The user must be able to delete a node after a confirmation step.
- **FR-NODE-06 — MUST:** The user must be able to choose or change a node type.
- **FR-NODE-07 — SHOULD:** The user should be able to duplicate a node, including selected documentation fields.
- **FR-NODE-08 — MUST:** Nodes must have stable identifiers so relationships remain valid when titles change or nodes are moved.
- **FR-NODE-09 — MUST:** The initial hierarchy must support multiple levels of nesting; there must not be a fixed shallow depth limit imposed by the UI.
- **FR-NODE-10 — MUST:** The UI must visually distinguish the project/root node, regular feature nodes, and any additional node types supported by the MVP.
- **FR-NODE-11 — SHOULD:** After deleting a node, connection, or project, the editor should offer a visible undo action for 10 seconds that restores exactly what was removed without discarding unrelated changes.

### 7.3 Node documentation

- **FR-DOC-01 — MUST:** Each node must support a title and a description.
- **FR-DOC-02 — SHOULD:** A node should support optional structured fields such as purpose, inputs, outputs, preconditions, main behavior, success result, failure result, and notes.
- **FR-DOC-03 — MUST:** The user must be able to edit node documentation from a properties panel or detail view.
- **FR-DOC-04 — MUST:** Changes to node documentation must be saved locally.
- **FR-DOC-05 — SHOULD:** The interface should indicate when a node has additional documentation, without requiring the user to open it.

### 7.4 Node hierarchy

- **FR-HIER-01 — MUST:** The user must be able to create a parent-child relationship by adding a child to a selected node.
- **FR-HIER-02 — MUST:** The project tree must display the hierarchy.
- **FR-HIER-03 — MUST:** The user must be able to expand and collapse branches in the project tree.
- **FR-HIER-04 — SHOULD:** The user should be able to move a node to a different parent, with confirmation or clear handling of the resulting hierarchy change.
- **FR-HIER-05 — MUST:** The application must prevent a node from becoming its own ancestor or creating a cycle in the parent-child hierarchy.

### 7.5 Connections and graph relationships

- **FR-CONN-01 — MUST:** The user must be able to connect two existing nodes using visible connection handles or an equivalent simple interaction.
- **FR-CONN-02 — MUST:** Connections must be allowed between nodes in different branches of the hierarchy.
- **FR-CONN-03 — MUST:** Top-level nodes or project areas must be connectable to one another.
- **FR-CONN-04 — MUST:** A node may have multiple incoming and outgoing connections.
- **FR-CONN-05 — MUST:** The user must be able to select and delete a connection.
- **FR-CONN-06 — SHOULD:** A connection should optionally have a label or relationship type, such as depends on, calls, leads to, or related to.
- **FR-CONN-07 — MUST:** Connections must be stored independently of node positions and parent-child hierarchy.
- **FR-CONN-08 — MUST:** The application must prevent duplicate connections of the same type between the same pair of nodes unless a future feature explicitly supports them.
- **FR-CONN-09 — MUST:** The application must prevent invalid self-connections unless a future use case explicitly supports them.

### 7.6 Visual canvas and navigation

- **FR-CAN-01 — MUST:** The canvas must occupy the primary area of the editor.
- **FR-CAN-02 — MUST:** The canvas must display nodes and their connections.
- **FR-CAN-03 — MUST:** The canvas must update when nodes or connections are added, edited, moved, or deleted.
- **FR-CAN-04 — MUST:** The user must be able to pan around the canvas.
- **FR-CAN-05 — MUST:** The user must be able to zoom in and out.
- **FR-CAN-06 — MUST:** The user must be able to fit the complete graph or current visible graph into the viewport.
- **FR-CAN-07 — MUST:** Selecting a node must visibly highlight it and open its properties panel.
- **FR-CAN-08 — SHOULD:** The canvas should provide a minimap for navigating larger graphs.
- **FR-CAN-09 — SHOULD:** The user should be able to collapse or expand a node's descendants to control visual complexity.
- **FR-CAN-10 — SHOULD:** The editor should provide a subtle grid or alignment guides to help position nodes.
- **FR-CAN-11 — MUST:** Canvas interaction controls must not make node editing or connection creation difficult to discover.
- **FR-CAN-12 — SHOULD:** The user should be able to automatically arrange the canvas into a readable layered layout that follows node connections and hierarchy without changing hierarchy, connections, or node content.
- **FR-CAN-13 — SHOULD:** The canvas should provide select, pan, and zoom tool modes, and the select tool should support selecting multiple nodes by dragging a selection box.

### 7.7 Editor layout

The initial desktop editor should contain three primary areas:

1. **Left sidebar:** Flow identity, current project, add-node action, and a collapsible hierarchical project tree.
2. **Main canvas:** The large interactive node graph, connection controls, zoom controls, fit-to-view action, and optional minimap.
3. **Right properties panel:** Details for the currently selected node or connection. It may be collapsed when nothing is selected.

- **FR-UI-01 — MUST:** The editor must make the canvas the main visual focus.
- **FR-UI-02 — MUST:** The user must be able to create a node without navigating away from the editor.
- **FR-UI-03 — MUST:** The user must be able to select a node from either the canvas or the project tree.
- **FR-UI-04 — MUST:** Selecting an item in the tree must locate or highlight the corresponding canvas node.
- **FR-UI-05 — SHOULD:** The interface should adapt to smaller screens, but desktop editing is the first design priority.
- **FR-UI-06 — SHOULD:** A command palette should make common actions (create a project or node, connect nodes, rename, switch views, navigate to a node) available from one searchable surface, reachable from a visible control and a keyboard shortcut.

### 7.8 Local persistence and data portability

- **FR-DATA-01 — MUST:** Project data must be stored on the user's device; a remote server must not be required for core functionality.
- **FR-DATA-02 — MUST:** The browser editor and VS Code webview must persist projects in IndexedDB and visibly report when only temporary memory storage is available.
- **FR-DATA-03 — MUST:** Changes must be persisted automatically without requiring a manual Save button for every edit.
- **FR-DATA-04 — MUST:** The user must be able to export a project or workspace backup to a portable file.
- **FR-DATA-05 — MUST:** The user must be able to import a previously exported backup.
- **FR-DATA-06 — MUST:** Import must validate the backup and show a useful error instead of silently accepting corrupt or unsupported data.
- **FR-DATA-07 — MUST:** The application must handle interrupted writes and unexpected closure as safely as reasonably possible.
- **FR-DATA-08 — SHOULD:** The application should show a storage or save status indicator, including warnings when persistent storage is unavailable or has been denied.
- **FR-DATA-09 — MUST:** The data layer must be abstracted so that the web storage implementation can later be replaced or complemented by native SQLite in the VS Code extension.

**Portability:** Browser and VS Code projects live in separate local stores. Users can transfer projects using versioned JSON backups. Schema v5 includes optional source-review baselines; older backups can be imported without them.

### 7.9 Offline operation

- **FR-OFF-01 — MUST:** After the initial app assets are available locally, the user must be able to open and use the core editor without an internet connection.
- **FR-OFF-02 — MUST:** Creating, editing, connecting, moving, and deleting nodes must work offline.
- **FR-OFF-03 — MUST:** Reading and editing locally stored projects must not call a remote API. The only permitted exception is the user-initiated AI request in §7.18.
- **FR-OFF-04 — SHOULD:** The web app should be installable as a Progressive Web App (PWA) where supported.
- **FR-OFF-05 — MUST:** The interface must not present offline operation as dependent on an online account or service.

### 7.10 Search and export

- **FR-UTIL-01 — SHOULD:** The user should be able to search the current project by title, description, ID, external key, type, Markdown, detail fields and linked source paths. The sidebar, Reader, alternate views and palette node search should use the same matching rules. Results should show context for matches outside the title.
- **FR-UTIL-02 — SHOULD:** Selecting a search result should locate and select the corresponding node.
- **FR-UTIL-03 — MUST:** The user must be able to export a restorable project backup.
- **FR-UTIL-04 — FUTURE:** Export documentation to Markdown, PDF, or image formats may be added after the initial editor is stable.

### 7.11 Local-network read-only sharing

LAN sharing is an optional extension of the MVP available when Flow runs inside the VS Code extension. It must not make core editing depend on a server, account, or internet connection.

- **FR-SHARE-01 — MUST:** The sharer must be able to start and stop a read-only share of the active project from the editor.
- **FR-SHARE-02 — MUST:** Sharing must be hosted by a small HTTP server run by the extension host on the local network. No database, cloud service, account, or third-party signaling service may be required.
- **FR-SHARE-03 — MUST:** Starting a share must produce a LAN URL, a share identifier, and an access password. A password is generated by default and may be chosen by the sharer.
- **FR-SHARE-04 — MUST:** A guest must supply the password before project content is returned, and failed attempts must be rate-limited.
- **FR-SHARE-05 — MUST:** Guests may send node comments to the owner. The guest interface must not offer project edit, delete, connect, or import actions.
- **FR-SHARE-06 — MUST:** The sharer's edits must appear in the guest view within a few seconds without the guest reloading the page.
- **FR-SHARE-07 — MUST:** A share must stop when the sharer stops it, switches or deletes the shared project, closes the editor or extension host, or reaches a bounded lifetime (4 hours by default). Stopping must invalidate the link.
- **FR-SHARE-08 — MUST:** Snapshots must use the versioned backup format and must be validated by the guest before rendering. Invalid or unsupported snapshots must show a clear error instead of partial data.
- **FR-SHARE-09 — MUST:** Project content must not be persisted on the guest device, sent to a remote service, or written to a database.
- **FR-SHARE-10 — MUST:** The interface must disclose that the link uses plain HTTP on the local network, that the password controls access but does not encrypt the board, and that sharing should be used only on trusted networks.
- **FR-SHARE-11 — SHOULD:** The sharer should see the link and password and be able to copy them, and should be warned when no LAN address is detected or when the share has ended.

- **FR-SHARE-12 — MUST** allow guests to expand a node’s Markdown, copy its source with success or failure feedback on a plain-HTTP share, and close the preview with Escape while preserving the selected node.
- **FR-SHARE-13 — MUST** let guests switch among Canvas, Table, Board, Docs and Reader independently of the host. Each view must use the current read-only share snapshot.

### 7.12 Terminal and MCP control (VS Code extension)

Terminal control is available only when Flow runs inside the VS Code extension, because a browser webview cannot expose its local database to another process. It must not make editing depend on a server, account, or internet connection.

- **FR-CLI-01 — MUST:** A workspace folder may be linked to one Flow project. Opening Flow in that workspace must open the linked project, creating and linking it on first use.
- **FR-CLI-02 — MUST:** Workspace links, queued commands, and results must be stored in a per-user application-data directory, never in the user's repository.
- **FR-CLI-03 — MUST:** The CLI must provide at least: `status`, `list`, `get`, `apply` (with dry run), `open`, `link`, and `result`.
- **FR-CLI-04 — MUST:** A plan must be validated before it is applied, applied atomically (no partial application on error), and idempotent by stable external node keys. Re-running a plan must update existing nodes rather than duplicate them.
- **FR-CLI-05 — MUST:** Plans must not delete nodes or projects.
- **FR-CLI-06 — MUST:** The local transport must be a same-user Unix socket or Windows named pipe in the application-data directory. It must not open a network listener, execute shell commands, or write to the workspace.
- **FR-CLI-07 — MUST:** Commands that arrive while Flow is not running may be queued in application data and must be reported to the caller as queued, not applied.
- **FR-CLI-08 — MUST:** Applying must use the same domain validation and persistence path as the UI, and must not report success when persistence failed.
- **FR-CLI-09 — SHOULD:** Nodes changed by a plan should record provenance (tool, timestamp, source files, optional commit).
- **FR-CLI-10 — MUST:** An MCP server must expose read and plan-apply tools over stdio, defaulting plan application to a dry run.
- **FR-CLI-11 — MUST:** Before applying a non-dry-run plan, the extension must write a portable backup of the project outside the repository and keep a bounded history of those backups.
- **FR-CLI-12 — MUST:** The extension must provide a command that installs the terminal CLI without requiring the user to clone the repository. It must write only outside the repository, keep a stable executable launcher across extension updates, and report missing Node.js or `PATH` requirements.
- **FR-CLI-13 — MUST:** The extension must provide commands that install each supported assistant's integration files into the user's assistant configuration: the Claude Code skill and `/flow-help` command, and the Codex `/flow-help` prompt. It must not edit MCP configuration files directly; MCP registration must go through the official assistant CLI and only after an explicit user action.
- **FR-CLI-14 — SHOULD:** If the terminal CLI is already installed, the extension should refresh the stable copy of the CLI when a new extension version activates, and should surface a notice in the Flow panel when that copy changed so the user knows to restart Claude Code for updated MCP tools.
- **FR-CLI-15 — MUST:** The extension must provide a one-click setup command that installs the terminal CLI, installs the selected assistants' integration files, and registers the MCP server through the official assistant CLI (`claude`, `codex`, or `copilot`) when it is available. It must not write into the workspace and must skip, rather than overwrite, files or commands that Flow did not create.
- **FR-CLI-16 — SHOULD:** On the first Flow: Open in a workspace, the extension should offer the one-click setup once, respect dismissal, and never repeat the offer automatically.
- **FR-CLI-17 — MUST:** Every node must expose its stable node id in the editor, with a one-click copy action. `flow get` and the MCP node-read tool must accept that id directly, in addition to external keys.
- **FR-CLI-18 — SHOULD:** Markdown generated by terminal/MCP plans may annotate code fences with a workspace-relative file path and line range. The editor should render that annotation as a link that opens the file in the VS Code editor and selects the range; files listed in node provenance should be openable the same way. The extension must refuse paths outside the workspace.
- **FR-CLI-19 — MUST:** An MCP plan-apply response must include the stable node id assigned to every node the plan created, with enough context (external key and title) to identify it.

- **FR-CLI-20 — MUST** provide **Flow: Clean** in the VS Code Command Palette. It must remove the extension and its installed CLI, all user-level Flow MCP registrations, and the assistant integration files Flow installed (the Claude skill and help command, and the Codex prompt).
- **FR-CLI-21 — MUST** offer keep, delete and optional backup choices on the same cleanup warning. The choice covers the editor’s project database, workspace links, documentation history, test cases and saved backups. Canceling either the warning or the folder picker must leave the installation intact. A requested backup must finish before removal begins.

### 7.13 VS Code Quick Access (editor integration)

Quick Access surfaces the documentation for an open source file directly from the VS Code editor title bar. The extension host owns a derived file-to-node index, so the action remains available while the Flow webview is closed.

- **FR-QA-01 — MUST:** When the active editor is a file in the workspace folder linked to Flow and at least one node in the linked project lists that file in `provenance.sourceFiles`, the editor title bar must show a Flow action. It must be hidden when the active file has no linked documentation or is outside the linked workspace.
- **FR-QA-02 — MUST:** The extension host must build and query a reverse file-to-node index. It must not scan or parse all nodes on every editor change, and it must not require the Flow webview to be open.
- **FR-QA-03 — MUST:** The index is a cache derived from the linked project. The webview must synchronize it to the host whenever the project changes. Project data remains authoritative in the webview's local database; the index must not become a second source of truth.
- **FR-QA-04 — MUST:** The index must persist for the workspace across extension restarts. If it has never been synchronized (for example, before Flow has been opened in that workspace), the action must stay hidden and the command must explain how to build it.
- **FR-QA-05 — MUST:** Clicking the action must open the matching documentation node in the Flow webview, creating or revealing the panel as needed. If several nodes reference the file, the user must choose one with a Quick Pick.
- **FR-QA-06 — MUST:** The action must generate a self-contained Claude Code prompt containing the node title, the complete Markdown documentation, the related source files, the currently open file, and the implementation-analysis instructions. It must copy the prompt to the clipboard.
- **FR-QA-07 — MUST:** A prompt must never be copied when the node has no documentation text, when the active file is outside the workspace, or when another error prevents the prompt from being whole.
- **FR-QA-08 — MUST:** Quick Access is workspace-scoped. It must ignore files outside the linked workspace and reject absolute, URI-style, or parent-escaping paths in provenance. It must normalize path separators and respect the OS path case rules.
- **FR-QA-09 — MUST:** The generated prompt must not include environment variables, credentials, secrets, or source-file contents. The extension must report clipboard or open failures instead of claiming success.
- **FR-QA-10 — SHOULD:** File-to-node indexing and prompt generation must be implemented as pure, unit-tested helpers independent of the VS Code API.
- **FR-QA-11 — MUST:** A workspace must expose the same Quick Access action as a bottom-right status-bar item so it can be run without the Command Palette. Its tooltip should indicate whether the active file is documented or whether Flow has not been indexed yet.

Implementation notes:

- The extension host stores the cached index in workspace state (`flow.quickAccessIndex`) and exposes the editor-title action through the `flow.hasDocumentation` context key.
- The status-bar action is always visible in a workspace and runs `flow.openDocumentation`; it explains the state in its tooltip when the active file has no linked documentation.
- The webview synchronizes the index over the existing webview message protocol; no second communication channel is introduced.
- Multi-root workspaces currently index only the workspace folder linked to Flow, consistent with FR-CLI-01.

Acceptance criteria:

- [ ] A documented file shows the Flow action in the editor title bar; an undocumented file does not.
- [ ] A bottom-right Flow status-bar button runs the same action without the Command Palette.
- [ ] Switching editor tabs updates the action without scanning all nodes.
- [ ] The action works with the Flow panel closed after the index has been synchronized.
- [ ] One match opens directly; multiple matches show a Quick Pick.
- [ ] The full node Markdown, related paths, and active file appear in the copied prompt.
- [ ] Clipboard and panel failures are surfaced clearly.
- [ ] Existing CLI, MCP, sharing, and editor behavior remain unaffected.

### 7.14 Documentation freshness in VS Code

For the workspace-linked project, compare each node’s provenance files against
their hashes at creation or explicit review. Surface changes and missing files in
the tree, canvas, and properties. Allow users to recheck saved files, repair a
source path, and accept a new baseline only after all linked files are readable.
Existing nodes without a baseline remain unreviewed until the user reviews them.

### 7.15 Focus and change impact

- **FR-FOCUS-01 — MUST:** Starting at the selected node, follow hierarchy children and outgoing explicit connections recursively. Keep reachable nodes visible at normal contrast, dim unrelated nodes and edges, and handle cycles. Changing selection shifts focus.
- **FR-IMPACT-01 — MUST:** Show directly connected nodes in either direction using explicit connections. Preserve source, target, and relationship labels. Offer a second-degree view and a control to fit affected nodes. List related source files and allow opening them in the linked VS Code workspace.

### 7.16 Local documentation history (VS Code)

- **FR-HIST-01 — MUST:** After a successful database save, record changed project snapshots in a per-project Git repository under Flow’s application-data directory outside the source workspace. Skip duplicate snapshots, preserve history after deletion, and warn if Git fails. No remote or push is required.
- **FR-HIST-02 — MUST:** The History dialog must show a revision timeline with timestamps and locally generated change descriptions. Existing generic commit titles must be explainable from snapshots without rewriting the commits.
- **FR-HIST-03 — MUST:** Selecting a revision must preview its differences from the current project. An explicit restore preserves the current version and applies the chosen whole-project snapshot as a new checkpoint.

### 7.17 Public website and browser editor

- **FR-WEB-01 — MUST:** Serve the product introduction at `/`, first-party guides at `/docs/`, and the working editor at `/app/`. Installation links must lead to Flow’s VS Code Marketplace listing.
- **FR-WEB-02 — MUST:** Visitors can launch the compact editor on demand or open the full editor. Both use the shared editor and browser-local storage. The extension build must continue to open the editor directly.
- **FR-WEB-03 — MUST:** Provide interactive examples of source review and the five documentation views, explain the Claude Code skill and MCP tools, and link to setup instructions. Website animations must respect reduced-motion preferences.

### 7.18 Optional AI assistant (TokenHarbor)

- **FR-AI-01 — MUST:** AI features are optional. Core editing must work without an API key, and the app must not call an AI service unless the user has saved a key and started a request.
- **FR-AI-02 — MUST:** The user saves a TokenHarbor API key in the Settings menu. The key and model are stored only on the device, never in project data, backup exports, or share snapshots.
- **FR-AI-03 — MUST:** The node panel offers a summary and a chat about the selected node. Each request sends only that node's text, its path, its immediate children and connections, and its documentation, capped in size.
- **FR-AI-04 — MUST:** Nothing is sent when a node is merely selected or edited. A request starts only when the user clicks Summarize or sends a chat message.
- **FR-AI-05 — MUST:** AI errors (missing key, rejected key, rate limit, network failure) are shown to the user and never change project data.
- **FR-AI-06 — SHOULD:** Replies stream into the panel and can be stopped.

The requests use the `openai` SDK pointed at TokenHarbor's OpenAI-compatible API (`https://tokenharbor.ai/v1`).

### 7.19 Documentation Reader

- **FR-READ-01:** Reader presents a node as a page with searchable hierarchy navigation, Markdown, images and previous/next links. Wide layouts include a heading outline.
- **FR-READ-02:** Entering Reader collapses the workspace sidebar. Contributors can open the existing Markdown editor from the page.

### 7.20 Testing workspace (VS Code)

- **FR-TEST-01:** Provide a workspace switch between Documentation and Testing. Support manual case creation with a title, steps and expected result, case filtering, and plain-text examples for creating and running the same case through Claude.
- **FR-TEST-06:** Cases may include Android app and build details, starting screen, device configuration, preconditions, test data, UI selectors and cleanup. Preserve this setup with each run.
- **FR-TEST-02:** Expose case creation, retrieval, listing and result recording through local MCP. Support Android UI actions through ADB on an authorized attached device or local emulator.
- **FR-TEST-03:** Each run records its case revision, device, time, status, steps, expected result and actual observations. Display expected and actual Markdown together. Support passed, failed and blocked outcomes and idempotent result retries.
- **FR-TEST-04:** Persist cases per workspace in Flow application data, outside documentation exports, sharing and the tested repository. Tool responses are visible to the Claude client.
- **FR-TEST-05:** The Claude testing skill directs the agent to leave the tested repository read-only, avoid commits and pushes, and ask the user to perform dangerous commands or irreversible device actions.

## 8. Suggested initial node types

Keep node types simple in the first version. The following are suggested defaults and can be expanded later:

| Type | Intended use |
|---|---|
| Project | Root or project-level container. |
| Module | A major area of the application, such as Authentication or Payments. |
| Feature | A user-facing or system-level capability. |
| Sub-feature | A smaller part of a feature. |
| Process | A step or operation in a workflow. |
| Decision | A branching condition with possible outcomes. |

The user should be able to change a node's type. The type should influence visual presentation, but it must not restrict which nodes can be connected unless a future rule is explicitly introduced.

## 9. Initial data model requirements

The implementation may choose its exact schema, but it must represent at least the following entities and concepts.

### Project

- `id` — stable unique identifier.
- `name` — required project name.
- `description` — optional description.
- `created_at` and `updated_at` — timestamps.

### Node

- `id` — stable unique identifier.
- `project_id` — owning project.
- `parent_id` — optional parent node identifier for hierarchy.
- `type` — project area, module, feature, sub-feature, process, decision, or supported custom type.
- `title` — required title.
- `description` — optional description.
- `details` — optional structured documentation fields or versioned JSON payload.
- `position_x` and `position_y` — canvas coordinates.
- `created_at` and `updated_at` — timestamps.

### Connection

- `id` — stable unique identifier.
- `project_id` — owning project.
- `source_node_id` — source node.
- `target_node_id` — destination node.
- `type` — optional relationship type.
- `label` — optional user-defined label.
- `created_at` and `updated_at` — timestamps, if needed.

### Data model rules

- A project's nodes and connections must not be mixed with another project unless an explicit future cross-project feature is designed.
- Hierarchy (`parent_id`) and graph connections must remain separate.
- Node titles are not identifiers; changing a title must not break relationships.
- Deleting a node must have defined behavior for its descendants and connected edges. The MVP should ask the user to confirm and clearly state whether descendants will also be deleted or moved.
- Imported data must be checked for missing nodes, broken references, duplicate IDs, invalid parent chains, and invalid edges.
- The database schema must include a schema version and support migrations.

## 10. User experience requirements

- The interface should be simple and focused rather than looking like a large enterprise dashboard.
- Use a light theme as the initial default, with a neutral background, subtle borders, compact typography, and one restrained accent color.
- Avoid excessive gradients, decorative illustrations, heavy shadows, and unnecessary panels.
- Nodes must be readable at normal zoom and should show concise information; full documentation belongs in the properties panel.
- Common actions must be discoverable: add node, add child, connect, edit, delete, zoom, pan, and fit to view.
- Provide empty states that explain how to create the first node and connection.
- Use confirmation for destructive actions and provide clear validation messages.
- Keyboard accessibility should be considered for selecting nodes, navigating controls, and editing fields.

## 11. Non-functional requirements

### Performance

- The editor should remain responsive during normal editing of a project with at least 100 nodes and 200 connections on a typical modern desktop browser.
- Node edits and connection changes should appear on the canvas without a full page reload.
- Large graph rendering should avoid unnecessary React re-renders where practical.

### Reliability and data safety

- Local changes should be committed promptly and consistently.
- The application should provide clear errors when local storage is unavailable, full, or inaccessible.
- Users should be encouraged to export backups; browser-managed storage can be cleared by the user or browser.
- Import and migration operations must avoid silently overwriting existing project data.

### Privacy and security

- The MVP must not upload project content to a server.
- The MVP must not require user registration or collect project content analytics.
- Any optional diagnostics added later must be opt-in and must not include project documentation by default.
- Imported files must be validated before being loaded.
- Local-network sharing must be opt-in, read-only, password-gated, time-bounded, and disclosed as unencrypted HTTP traffic. Shared content must be limited to the one project the sharer selected.

### Maintainability and portability

- Use TypeScript for shared application logic and UI code where practical.
- Separate the graph/documentation domain logic from browser-specific storage and UI concerns.
- Define storage interfaces so the web app and future VS Code extension can use different storage adapters.
- Keep project export format versioned and documented.
- Avoid tying core graph operations directly to React components or browser APIs.

## 12. Recommended technical direction

These are implementation recommendations rather than mandatory product behavior:

- **Frontend:** React + TypeScript.
- **Build tooling:** Vite or an equivalent modern frontend build tool.
- **Graph canvas:** React Flow (`@xyflow/react`) or an equivalent node-based graph library.
- **Styling:** A consistent component system with CSS variables or a utility CSS framework.
- **Local database:** IndexedDB with a visible in-memory fallback.
- **Offline delivery:** PWA manifest and service worker to cache the app shell and static assets.
- **State management:** A small predictable state layer; keep graph domain operations in framework-independent modules.
- **VS Code integration:** VS Code extension host plus a webview that can reuse the React editor and shared packages.

Verify IndexedDB save and reload behavior in supported browsers, including the visible fallback when storage is unavailable.

## 13. VS Code extension architecture

The VS Code extension is now implemented. These requirements keep the web app and shared core portable so the extension and future hosts reuse them rather than fork them.

- **ARCH-01:** Keep project, node, hierarchy, connection, validation, and graph operations in a shared core package or framework-independent modules.
- **ARCH-02:** Keep persistence behind repository or storage interfaces.
- **ARCH-03:** Keep the graph editor UI reusable so it can be hosted in a VS Code webview.
- **ARCH-04:** Keep web-only services, such as browser storage and service-worker registration, outside the shared core.
- **ARCH-05:** Use a versioned, portable project data format so projects can move between the web app and extension.
- **ARCH-06:** Do not assume the browser and VS Code extension share the same physical database file. They should share the data model and import/export format while using platform-appropriate storage adapters.
- **ARCH-07:** Keep the read-only LAN share server in the extension host (Node), outside shared core and the web app, because browsers cannot accept incoming connections. The guest viewer may reuse the editor's rendering components in a read-only mode but must not depend on the sharer's local store.
- **ARCH-08:** Keep terminal/MCP transport, application-data paths, workspace linking, and queuing in the extension host and CLI. Shared core may expose pure plan operations, but must not know about sockets, filesystem paths, or VS Code.

The VS Code extension now implements opening a Flow view, linking a project to a workspace, and terminal/MCP control. Native SQLite in the extension remains a future storage option.

## 14. MVP acceptance criteria

The initial release is acceptable when all of the following can be demonstrated:

1. A user can launch Flow without creating an account.
2. A user can create, rename, open, and delete a local project.
3. A user can create a project-level node and add multiple levels of child nodes.
4. A user can edit each node's title, description, type, and supported documentation fields.
5. A user can connect two nodes that are not parent and child, including nodes from different branches.
6. A user can create multiple incoming and outgoing connections for a node.
7. A user can select and remove a connection.
8. A user can drag nodes, pan the canvas, zoom, and fit the graph to view.
9. Selecting a node opens its properties and selecting it from the tree locates it on the canvas.
10. The project tree and canvas reflect the same underlying project data.
11. All changes persist locally after closing and reopening the app.
12. Core editing works with the network disconnected after the app has been loaded and cached.
13. A user can export a project backup and import it again without losing its hierarchy, details, node positions, or connections.
14. The application clearly reports storage, import, or data-validation errors.
15. No project documentation is sent to a remote server during normal MVP usage, except for an AI summary or chat request the user explicitly starts (§7.18).
16. Opening Flow in a workspace selects the project linked to that workspace, creating and linking one on first use without writing to the repository.
17. A terminal CLI can read the project and apply a validated, atomic, idempotent documentation plan; re-running the same plan does not duplicate nodes.
18. An MCP client can discover and call the Flow status/list/get/apply tools over stdio.
19. A user can install the terminal CLI and Claude integration from inside the extension, without cloning the repository or writing into the workspace.
20. A user can run one setup command that installs the CLI and Claude integration, registers MCP when Claude Code is available, and links the current workspace.
21. A visitor can launch the editor inline or at `/app/`, save a node, and reopen it in the same browser. The VS Code extension still opens the editor directly.
22. Given a connection from Checkout to Payments, focusing Payments excludes an incoming-only caller; Show impact on Payments includes Checkout.
23. After a linked file changes, its reviewed node is flagged until its saved contents match the baseline or the user reviews it again.
24. Given two saved revisions, the user can preview and restore the older one in History and still find the newer one afterward.

## 15. Suggested implementation milestones

### Milestone 1 — Editor foundation

- Set up the web app and base editor layout.
- Add the canvas, node rendering, selection, pan, zoom, and fit-to-view controls.
- Add the left project tree and right properties panel.

### Milestone 2 — Nodes and hierarchy

- Implement project and node models.
- Create, edit, move, delete, and nest nodes.
- Synchronize the tree and canvas views.

### Milestone 3 — Graph connections

- Add connection handles and edge creation.
- Support cross-branch and project-level connections.
- Add edge selection, labels if included, and deletion.
- Validate graph references and hierarchy cycles.

### Milestone 4 — Documentation and local persistence

- Add node documentation fields.
- Implement IndexedDB persistence.
- Add schema versioning and migrations.
- Add backup export and import.

### Milestone 5 — Offline readiness and polish

- Cache the app shell and required static assets.
- Verify offline editing and restart persistence.
- Add storage status, empty states, validation, and error handling.
- Test performance with representative project sizes.

### Implemented milestone — VS Code extension

- Reuse shared core, data models, graph logic, and editor UI where practical.
- Implement VS Code workspace integration and extension-specific storage.
- Support import/export compatibility with the web app.

### Future milestone — AI capabilities

AI-assisted documentation writing, codebase analysis, and automatic relationship suggestions may be explored later. They must remain optional and must not be required for core editing.

## 16. Open product decisions

The following decisions can be made during implementation without blocking the initial design:

- Whether the MVP supports custom node types or only predefined types.
- Whether connection labels and relationship types are included in the first release or added immediately after basic connections.
- Whether users can re-parent nodes by dragging them in the tree or only through a properties action.
- Whether deleting a parent offers both cascade-delete and move-children options.
- Which browsers are officially supported for persistent IndexedDB storage.
- Whether export is per-project or for the complete workspace, or both.
- Whether Markdown editing is needed for node descriptions in the MVP.

## 17. Definition of success

Flow's first release is successful when a developer can independently create a useful map of an application, break its modules into detailed features, connect related parts across the graph, document how those parts behave, and return later to find the complete project map intact — all without needing an internet connection or an AI service.

---

**End of document — Flow Project Requirements**
