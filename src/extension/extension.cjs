const vscode = require('vscode');
const path = require('path');
const fs = require('fs');
const { ShareServer } = require('./shareServer.cjs');
const { CommandServer } = require('./commandServer.cjs');
const protocol = require('./protocol.cjs');
const installer = require('./installer.cjs');
const setup = require('./setup.cjs');
const clean = require('./clean.cjs');
const quickAccess = require('./quickAccess.cjs');

const THEME_STATE_KEY = 'flow.theme';
const SETUP_PROMPT_KEY = 'flow.setupOffered';
const QUICK_ACCESS_INDEX_KEY = 'flow.quickAccessIndex';
const QUICK_ACCESS_CONTEXT_KEY = 'flow.hasDocumentation';
const PANEL_READY_TIMEOUT_MS = 20_000;

/**
 * Locates the changelog inside an installed extension. vsce normalizes the
 * packaged filename to `changelog.md`, while the repository keeps the
 * conventional `CHANGELOG.md` — match either, because case-sensitive
 * filesystems (Linux) would otherwise miss the packaged file.
 */
function resolveChangelogPath(extensionPath) {
  try {
    const match = fs
      .readdirSync(extensionPath)
      .find((entry) => entry.toLowerCase() === 'changelog.md');
    if (match) return path.join(extensionPath, match);
  } catch {
    // Treated as "not available" below.
  }
  return null;
}
const COMMAND_TIMEOUT_MS = 30_000;
const APPLY_TIMEOUT_MS = 120_000;
// TokenHarbor's CLI allowance endpoint does not send CORS headers, so the
// webview cannot call it directly. The extension host performs the request.
const TOKEN_HARBOR_USAGE_URL = 'https://tokenharbor.ai/api/cli/free-tier';
const TOKEN_HARBOR_USAGE_TIMEOUT_MS = 15_000;

function hostFlowTheme() {
  const kind = vscode.window.activeColorTheme.kind;
  if (kind === vscode.ColorThemeKind.Light || kind === vscode.ColorThemeKind.HighContrastLight) {
    return 'light';
  }
  return 'dark';
}

function isValidTheme(theme) {
  return theme === 'light' || theme === 'dark';
}

const { createDocumentHistory, historyDirectory, readHistory } = require('./documentHistory.cjs');
const { sourceHashes } = require('./sourceHashes.cjs');

function errorText(error) {
  return error instanceof Error ? error.message : 'Unexpected error.';
}

function activate(context) {
  const shareServer = new ShareServer({
    webviewRoot: path.join(context.extensionPath, '.flow-extension', 'webview'),
  });
  context.subscriptions.push({
    dispose: () => {
      void shareServer.dispose();
    },
  });

  const workspaceFolder = vscode.workspace.workspaceFolders?.[0] ?? null;
  const workspacePath = workspaceFolder ? workspaceFolder.uri.fsPath : null;
  const workspaceName = workspacePath
    ? path.basename(workspacePath) || 'Workspace'
    : null;
  const appDataDir = protocol.dataDir();
  const recordHistory = createDocumentHistory(appDataDir);
  let lastHistoryError = '';
  const workspaceKey = workspacePath ? protocol.workspaceKey(workspacePath) : null;

  // If the user already installed the terminal CLI, keep its stable copy in
  // sync with this extension version. This never installs it implicitly.
  // The MCP registration points at this stable copy, so a refreshed file is
  // what Claude Code runs next session; the webview surfaces it when the
  // version actually changed.
  const cliRefresh = installer.refreshCliTools({
    extensionPath: context.extensionPath,
    appDataDir,
  });

  let panel = null;
  let panelReady = null;
  let commandServer = null;
  let cleanPromptOpen = false;
  let cleaning = false;
  const pendingCommands = new Map();
  // Reverse file-to-node index for editor Quick Access. It is a cache derived
  // from the linked project, synchronized by the webview; the project itself
  // remains authoritative in the webview's IndexedDB.
  let quickAccessIndex = null;
  let quickAccessNodes = new Map();
  let quickAccessStatus = null;

  if (workspaceFolder && vscode.workspace.onDidSaveTextDocument) {
    context.subscriptions.push(vscode.workspace.onDidSaveTextDocument(document => {
      if (!panel || vscode.workspace.getWorkspaceFolder(document.uri)?.uri.fsPath !== workspacePath) return;
      void panel.webview.postMessage({
        type: 'flow:sourceSaved',
        path: vscode.workspace.asRelativePath(document.uri, false),
      });
    }));
  }

  function makeReadyState() {
    let resolve;
    const promise = new Promise((settle) => {
      resolve = settle;
    });
    return { promise, resolve, done: false };
  }

  function currentLinkedProjectId() {
    if (!workspaceKey) return null;
    try {
      return protocol.getWorkspaceEntry(appDataDir, workspaceKey)?.projectId ?? null;
    } catch {
      return null;
    }
  }

  function buildBootstrap() {
    const savedTheme = context.globalState.get(THEME_STATE_KEY);
    return {
      theme: isValidTheme(savedTheme) ? savedTheme : null,
      hostTheme: hostFlowTheme(),
      supportsDocumentHistory: true,
      supportsTesting: true,
      workspace:
        !cleaning && workspacePath && workspaceName
          ? {
              projectId: currentLinkedProjectId(),
              workspaceName,
            }
          : null,
      cliUpdate:
        cliRefresh.updated && cliRefresh.toVersion
          ? { version: cliRefresh.toVersion }
          : null,
    };
  }

  function openFlowPanel({ reveal = true } = {}) {
    if (panel) {
      if (reveal) panel.reveal();
      return panel;
    }

    const created = vscode.window.createWebviewPanel(
      'flow',
      'Flow',
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [
          vscode.Uri.joinPath(context.extensionUri, '.flow-extension', 'webview'),
        ],
      },
    );
    panel = created;
    panelReady = makeReadyState();
    const owner = created;

    created.webview.html = getWebviewHtml(context, created.webview, buildBootstrap());
    created.webview.onDidReceiveMessage(
      (message) => {
        void handleWebviewMessage(owner, message);
      },
      undefined,
      context.subscriptions,
    );

    created.onDidDispose(
      () => {
        void shareServer.stopByOwner(owner);
        if (panel === created) {
          panel = null;
          panelReady = null;
        }
        for (const [requestId, pending] of pendingCommands) {
          clearTimeout(pending.timer);
          pending.reject(new Error('The Flow panel was closed.'));
          pendingCommands.delete(requestId);
        }
      },
      null,
      context.subscriptions,
    );

    if (reveal) created.reveal();
    return created;
  }

  /**
   * Open Flow's per-user application-data directory in the OS file manager.
   * This directory holds workspace links, the command queue, and pre-apply
   * backups; project documents themselves remain in the webview's IndexedDB.
   */
  async function openDataFolder() {
    protocol.ensurePrivateDir(appDataDir);
    const uri = vscode.Uri.file(appDataDir);
    const opened = await vscode.env.openExternal(uri);
    if (!opened) {
      await vscode.commands.executeCommand('revealFileInOS', uri);
    }
  }

  function clampLine(value, lineCount) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    return Math.min(Math.max(1, Math.floor(value)), lineCount);
  }

  /**
   * Open a repository-relative source file in the editor and select a 1-based
   * line range. Paths are workspace-scoped so Markdown cannot open arbitrary
   * files on the machine.
   */
  async function openSourceFile(sourcePath, startLine, endLine) {
    if (typeof sourcePath !== 'string') {
      return { ok: false, error: 'Invalid source path.' };
    }
    const relative = sourcePath.trim();
    if (!relative || relative.length > 500) {
      return { ok: false, error: 'Invalid source path.' };
    }
    if (!workspacePath) {
      return {
        ok: false,
        error: 'Open a folder in VS Code before opening source files.',
      };
    }
    let workspaceRoot;
    try {
      workspaceRoot = protocol.normalizeWorkspace(workspacePath);
    } catch {
      workspaceRoot = workspacePath;
    }
    const resolved = path.resolve(workspaceRoot, relative);
    // Resolve symlinks before the boundary check so a link inside the
    // workspace cannot point the editor at an outside file.
    let target = resolved;
    try {
      target = fs.realpathSync(resolved);
    } catch {
      /* The open call below reports a missing file. */
    }
    if (!protocol.isInsideWorkspace(workspaceRoot, target)) {
      return {
        ok: false,
        error: `Flow will not open "${relative}" because it is outside the workspace.`,
      };
    }
    const uri = vscode.Uri.file(target);

    let document;
    try {
      document = await vscode.workspace.openTextDocument(uri);
    } catch (error) {
      return { ok: false, error: `Could not open ${relative}: ${errorText(error)}` };
    }

    const showOptions = {
      viewColumn: vscode.ViewColumn.Active,
      preview: false,
    };
    if (typeof startLine === 'number' && Number.isFinite(startLine)) {
      const lines = Math.max(1, document.lineCount);
      const start = clampLine(startLine, lines) ?? 1;
      const end = Math.max(start, clampLine(endLine, lines) ?? start);
      showOptions.selection = new vscode.Range(
        new vscode.Position(start - 1, 0),
        document.lineAt(end - 1).range.end,
      );
    }
    try {
      await vscode.window.showTextDocument(document, showOptions);
    } catch (error) {
      return { ok: false, error: `Could not show ${relative}: ${errorText(error)}` };
    }
    return { ok: true };
  }

  function waitForPanelReady(timeoutMs = PANEL_READY_TIMEOUT_MS) {
    const ready = panelReady;
    if (!ready || ready.done) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('Flow did not finish loading.'));
      }, timeoutMs);
      ready.promise.then(
        () => {
          clearTimeout(timer);
          resolve();
        },
        (error) => {
          clearTimeout(timer);
          reject(error);
        },
      );
    });
  }

  async function sendWebviewCommand(command, payload, options = {}) {
    const target = openFlowPanel();
    if (!target) throw new Error('Could not open the Flow panel.');
    await waitForPanelReady();
    const timeoutMs = options.timeoutMs ?? COMMAND_TIMEOUT_MS;
    const requestId = protocol.randomId('cmd');

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingCommands.delete(requestId);
        reject(new Error('Flow did not respond to the command.'));
      }, timeoutMs);
      pendingCommands.set(requestId, { resolve, reject, timer });
      void target.webview.postMessage({
        type: 'flow:command',
        requestId,
        command,
        payload,
      });
    });
  }

  /* ------------------------------------------------------ Quick Access */

  function restoreQuickAccessIndex() {
    if (!workspacePath) return null;
    // Do not surface a cache that belongs to a project this workspace is no
    // longer linked to.
    const linkedProjectId = currentLinkedProjectId();
    if (!linkedProjectId) return null;
    try {
      const index = quickAccess.normalizeIndex(
        context.workspaceState.get(QUICK_ACCESS_INDEX_KEY),
        { platform: process.platform },
      );
      return index && index.projectId === linkedProjectId ? index : null;
    } catch {
      return null;
    }
  }

  /** The active editor's path relative to the workspace Flow is linked to. */
  function activeWorkspaceFile() {
    if (!workspacePath) return null;
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.uri.scheme !== 'file') return null;
    const folder = vscode.workspace.getWorkspaceFolder(editor.document.uri);
    if (!folder) return null;

    // Multi-root workspaces only index the folder linked to Flow, so a file in
    // another root can never turn on the editor action. Both values come from
    // the same VS Code workspace-folder object, so no filesystem lookup is
    // needed on every tab switch.
    if (folder.uri.fsPath !== workspacePath) return null;

    return quickAccess.normalizeRelativePath(
      vscode.workspace.asRelativePath(editor.document.uri, false),
    );
  }

  function quickAccessMatches() {
    const file = activeWorkspaceFile();
    if (!file || !quickAccessIndex) return { file, nodes: [] };
    return {
      file,
      nodes: quickAccess.findNodesForFile(
        quickAccessIndex,
        file,
        process.platform,
        quickAccessNodes,
      ),
    };
  }

  function updateQuickAccessStatus(matches) {
    if (!quickAccessStatus) return;
    const node = matches.nodes[0];
    quickAccessStatus.text = '$(book) Flow';
    if (node) {
      quickAccessStatus.tooltip = `Open Flow documentation for "${node.title}"`;
    } else if (!matches.file) {
      quickAccessStatus.tooltip = 'Open a file to use Flow Quick Access';
    } else if (!quickAccessIndex) {
      quickAccessStatus.tooltip =
        'Open Flow once to build the documentation index';
    } else {
      quickAccessStatus.tooltip =
        'No Flow documentation is linked to the active file';
    }
    quickAccessStatus.show();
  }

  async function updateQuickAccessContext() {
    const matches = quickAccessMatches();
    updateQuickAccessStatus(matches);
    await vscode.commands.executeCommand(
      'setContext',
      QUICK_ACCESS_CONTEXT_KEY,
      matches.nodes.length > 0,
    );
    return matches;
  }

  async function openDocumentationForActiveFile() {
    const matches = quickAccessMatches();
    const file = matches.file;
    if (!file) {
      vscode.window.showWarningMessage(
        'Open a file inside the folder linked to Flow to use Quick Access.',
      );
      return;
    }
    if (!quickAccessIndex) {
      vscode.window.showInformationMessage(
        'Flow has not indexed documentation for this workspace yet. Open Flow once, then try again.',
      );
      return;
    }
    if (matches.nodes.length === 0) {
      vscode.window.showInformationMessage(
        'No Flow documentation is linked to the active file.',
      );
      return;
    }

    let node = matches.nodes[0];
    if (matches.nodes.length > 1) {
      const picked = await vscode.window.showQuickPick(
        matches.nodes.map((candidate) => ({
          label: candidate.title || 'Untitled node',
          description: candidate.sourceFiles.join(', '),
          node: candidate,
        })),
        {
          placeHolder: `Select Flow documentation for ${file}`,
          matchOnDescription: true,
        },
      );
      if (!picked) return;
      node = picked.node;
    }

    let prompt;
    try {
      prompt = quickAccess.generateClaudePrompt({
        projectName: quickAccessIndex.projectName,
        node,
        activeFile: file,
      });
    } catch (error) {
      vscode.window.showWarningMessage(errorText(error));
      return;
    }

    try {
      await vscode.env.clipboard.writeText(prompt);
    } catch (error) {
      vscode.window.showErrorMessage(
        `Could not copy the Claude Code prompt: ${errorText(error)}`,
      );
      return;
    }

    try {
      const response = await sendWebviewCommand('openNode', {
        projectId: quickAccessIndex.projectId,
        nodeId: node.id,
      });
      if (!response || response.ok !== true) {
        throw new Error(
          (response && response.errors && response.errors[0]) ||
            'Flow could not open the documentation node.',
        );
      }
    } catch (error) {
      vscode.window.showWarningMessage(
        `Claude Code prompt copied, but Flow could not open the documentation: ${errorText(error)}`,
      );
      return;
    }

    vscode.window.showInformationMessage(
      'Flow documentation opened. Claude Code prompt copied to clipboard.',
    );
  }

  async function handleWebviewMessage(owner, message) {
    if (!message || typeof message !== 'object') return;

    const post = (payload) => {
      void owner.webview.postMessage(payload);
    };

    try {
      switch (message.type) {
        case 'flow:testing': {
          if (owner !== panel) return;
          try {
            if (message.command === 'copy-run-prompt') {
              const { testingCommand, buildRunPrompt } = require('./testCases.cjs');
              const node = testingCommand(appDataDir, workspaceKey, 'test-get', message.data);
              if (node.revision !== message.data.revision) throw new Error('Case changed. Reopen it before copying the prompt.');
              await vscode.env.clipboard.writeText(buildRunPrompt(node));
              post({ type: 'flow:testingReply', id: message.id, result: true });
              return;
            }
            if (!['test-list', 'test-get', 'test-upsert', 'test-delete'].includes(message.command)) throw new Error('Invalid testing command.');
            const result = require('./testCases.cjs').testingCommand(appDataDir, workspaceKey, message.command, message.data);
            post({ type: 'flow:testingReply', id: message.id, result });
          } catch (error) { post({ type: 'flow:testingReply', id: message.id, error: errorText(error) }); }
          return;
        }
        case 'flow:historyRead': {
          const { id, requestId, revision, checkpoint } = message;
          const reply = { type: 'flow:historyReply', requestId };
          try {
            if (typeof id !== 'string' || !id || owner !== panel) throw new Error('Reopen Flow and select a project.');
            if (message.preview === true) {
              if (!revision || checkpoint?.projects?.[0]?.id !== id) throw new Error('Invalid preview request.');
              const snapshot = await readHistory(appDataDir, id, revision);
              const changes = require('./historySummary.cjs').describeChanges(checkpoint.projects[0], snapshot.projects[0]);
              post({ ...reply, result: changes });
              return;
            }
            if (revision !== undefined) {
              if (checkpoint?.format !== 'flow-backup' || checkpoint.projects?.length !== 1 ||
                  checkpoint.projects[0]?.id !== id) throw new Error('Invalid project checkpoint.');
              if (vscode.workspace.workspaceFolders?.some(folder =>
                protocol.isInsideWorkspace(folder.uri.fsPath, path.join(appDataDir, 'document-history'))))
                throw new Error('History must be outside the workspace.');
              await recordHistory(id, checkpoint);
            }
            post({ ...reply, result: await readHistory(appDataDir, id, revision) });
          } catch (error) { post({ ...reply, error: errorText(error) }); }
          return;
        }

        case 'flow:documentHistory': {
          const { id, backup } = message;
          if (typeof id !== 'string' || !id || (backup !== null &&
              (backup?.format !== 'flow-backup' || backup.projects?.length !== 1 ||
               backup.projects[0]?.id !== id))) return;
          try {
            const directory = path.join(appDataDir, 'document-history');
            if (vscode.workspace.workspaceFolders?.some(folder =>
              protocol.isInsideWorkspace(folder.uri.fsPath, directory))) {
              throw new Error('Choose a Flow data directory outside the open workspace.');
            }
            await recordHistory(id, backup, message.seed === true);
            lastHistoryError = '';
          } catch (error) {
            const reason = errorText(error);
            if (reason !== lastHistoryError) {
              lastHistoryError = reason;
              vscode.window.showWarningMessage('Flow saved the database but could not record local Git history: ' + reason);
            }
          }
          return;
        }

        case 'flow:sourceHashes': {
          const reply = { type: 'flow:sourceHashesResult', requestId: message.requestId };
          try {
            if (owner !== panel || !workspacePath || !message.projectId ||
                message.projectId !== currentLinkedProjectId()) {
              throw new Error('The project is no longer linked to this workspace.');
            }
            const entries = await sourceHashes(workspacePath, message.files);
            post({ ...reply, entries });
          } catch (error) {
            post({ ...reply, error: errorText(error) });
          }
          return;
        }

        case 'flow:setTheme':
          if (isValidTheme(message.theme)) {
            await context.globalState.update(THEME_STATE_KEY, message.theme);
          }
          return;

        case 'flow:copyText':
          if (typeof message.text === 'string' && message.text.length <= 100000) {
            await vscode.env.clipboard.writeText(message.text);
          }
          return;

        case 'flow:appReady':
          // A reloaded webview must not leave an orphaned share running.
          await shareServer.stopByOwner(owner);
          return;

        case 'flow:openDataFolder':
          try {
            await openDataFolder();
          } catch (error) {
            vscode.window.showErrorMessage(
              `Could not open the Flow data folder: ${errorText(error)}`,
            );
          }
          return;

        case 'flow:openSourceFile': {
          const requestId =
            typeof message.requestId === 'string' ? message.requestId : '';
          let result;
          try {
            result = await openSourceFile(
              message.path,
              message.startLine,
              message.endLine,
            );
          } catch (error) {
            result = { ok: false, error: errorText(error) };
          }
          if (requestId) {
            post({ type: 'flow:openSourceResult', requestId, ...result });
          }
          return;
        }

        case 'flow:tokenHarborUsage': {
          const requestId =
            typeof message.requestId === 'string' ? message.requestId : '';
          if (!requestId) return;
          const apiKey =
            typeof message.apiKey === 'string' ? message.apiKey.trim() : '';
          if (!apiKey || apiKey.length > 500) {
            post({
              type: 'flow:tokenHarborUsageResult',
              requestId,
              ok: false,
              error: 'Add your TokenHarbor API key in Settings first.',
            });
            return;
          }
          try {
            const response = await fetch(TOKEN_HARBOR_USAGE_URL, {
              method: 'GET',
              headers: {
                Authorization: `Bearer ${apiKey}`,
                Accept: 'application/json',
              },
              signal: AbortSignal.timeout(TOKEN_HARBOR_USAGE_TIMEOUT_MS),
            });
            let body = null;
            try {
              body = await response.json();
            } catch {
              // The webview turns a non-2xx body into a clearer message.
            }
            post({
              type: 'flow:tokenHarborUsageResult',
              requestId,
              ok: true,
              status: response.status,
              body,
            });
          } catch {
            post({
              type: 'flow:tokenHarborUsageResult',
              requestId,
              ok: false,
              error: 'Could not reach TokenHarbor. Check your internet connection.',
            });
          }
          return;
        }

        case 'flow:changelogRead': {
          const requestId =
            typeof message.requestId === 'string' ? message.requestId : '';
          if (!requestId) return;
          // CHANGELOG.md ships inside every vsce package (normalized to
          // changelog.md); serve it to the webview over the existing protocol.
          const changelogPath = resolveChangelogPath(context.extensionPath);
          if (!changelogPath) {
            post({
              type: 'flow:changelogError',
              requestId,
              error: 'The Flow changelog is not included in this installation.',
            });
            return;
          }
          try {
            const content = await fs.promises.readFile(changelogPath, 'utf8');
            post({ type: 'flow:changelogContent', requestId, markdown: content });
          } catch {
            post({
              type: 'flow:changelogError',
              requestId,
              error: 'The Flow changelog could not be read in this installation.',
            });
          }
          return;
        }

        case 'flow:commandsReady':
          if (owner !== panel) return;
          if (panelReady && !panelReady.done) {
            panelReady.done = true;
            panelReady.resolve();
          }
          if (commandServer && !cleaning) void commandServer.drainQueue();
          return;

        case 'flow:workspaceProject': {
          if (!workspaceKey || !workspacePath || !workspaceName) return;
          if (typeof message.projectId !== 'string' || !message.projectId) return;
          if (message.projectId.length > 100) return;
          protocol.setWorkspaceEntry(appDataDir, workspaceKey, {
            projectId: message.projectId,
            workspacePath,
            name: workspaceName,
          });
          // A relink must not keep showing the previous project's documents.
          if (quickAccessIndex && quickAccessIndex.projectId !== message.projectId) {
            quickAccessIndex = null;
            quickAccessNodes = new Map();
            try {
              await context.workspaceState.update(QUICK_ACCESS_INDEX_KEY, undefined);
            } catch {
              /* the in-memory index is already cleared */
            }
            void updateQuickAccessContext();
          }
          return;
        }

        case 'flow:quickAccessIndex': {
          if (!workspacePath) return;
          const incomingProjectId =
            typeof message.projectId === 'string' ? message.projectId : '';
          const linkedProjectId = currentLinkedProjectId();
          // Never replace this workspace's cache with another project's index.
          if (
            incomingProjectId &&
            linkedProjectId &&
            incomingProjectId !== linkedProjectId
          ) {
            return;
          }
          // Rebuild the reverse map from the validated nodes instead of
          // trusting a serialized map. An empty project id clears the cache.
          quickAccessIndex = quickAccess.buildIndex(message, {
            platform: process.platform,
          });
          quickAccessNodes = quickAccess.buildNodeMap(quickAccessIndex);
          try {
            await context.workspaceState.update(
              QUICK_ACCESS_INDEX_KEY,
              quickAccessIndex,
            );
          } catch (error) {
            console.error('Could not persist the Flow Quick Access index:', error);
          }
          void updateQuickAccessContext();
          return;
        }

        case 'flow:commandResult': {
          const requestId =
            typeof message.requestId === 'string' ? message.requestId : '';
          const pending = pendingCommands.get(requestId);
          if (!pending) return;
          pendingCommands.delete(requestId);
          clearTimeout(pending.timer);
          pending.resolve({
            ok: message.ok === true,
            ...(message.result !== undefined ? { result: message.result } : {}),
            ...(Array.isArray(message.errors)
              ? {
                  errors: message.errors.filter(
                    (entry) => typeof entry === 'string',
                  ),
                }
              : {}),
          });
          return;
        }

        case 'flow:shareStart': {
          const requestId =
            typeof message.requestId === 'string' ? message.requestId : null;
          try {
            const share = await shareServer.start({
              snapshot: message.snapshot,
              password: message.password,
              theme: isValidTheme(message.theme) ? message.theme : hostFlowTheme(),
              owner,
            });
            if (requestId) {
              post({ type: 'flow:shareStatus', requestId, ok: true, share });
            }
          } catch (error) {
            if (requestId) {
              post({
                type: 'flow:shareStatus',
                requestId,
                ok: false,
                error: errorText(error),
              });
            }
          }
          return;
        }

        case 'flow:shareUpdate': {
          if (typeof message.shareId !== 'string') return;
          try {
            await shareServer.update({
              shareId: message.shareId,
              snapshot: message.snapshot,
              owner,
            });
          } catch (error) {
            post({
              type: 'flow:shareError',
              shareId: message.shareId,
              error: errorText(error),
            });
          }
          return;
        }

        case 'flow:shareStop': {
          const requestId =
            typeof message.requestId === 'string' ? message.requestId : null;
          if (typeof message.shareId === 'string') {
            await shareServer.stop(message.shareId, owner);
          }
          if (requestId) {
            post({ type: 'flow:shareStatus', requestId, ok: true });
          }
          return;
        }

        default:
          return;
      }
    } catch (error) {
      console.error('Flow message failed:', error);
    }
  }

  /**
   * The workspace-linked project is the default target for reads and plans.
   * If the link is stale (the project was deleted), fall back to whichever
   * project the app opened for this workspace.
   */
  async function resolveCommandProjectId() {
    const status = await sendWebviewCommand('status', {});
    const projects =
      status && status.ok && status.result && Array.isArray(status.result.projects)
        ? status.result.projects
        : [];
    const mapped = currentLinkedProjectId();
    if (mapped && projects.some((project) => project && project.id === mapped)) {
      return mapped;
    }
    const active =
      status && status.ok && status.result ? status.result.activeProjectId : null;
    return typeof active === 'string' ? active : null;
  }

  async function handleCommand(request) {
    if (cleaning) return { ok: false, errors: ['Flow cleanup is in progress.'] };
    switch (request.command) {
      case 'test-list':
      case 'test-get':
      case 'test-upsert':
      case 'test-result': {
        const result = require('./testCases.cjs').testingCommand(appDataDir, workspaceKey, request.command, request.payload);
        if (request.command === 'test-upsert' || request.command === 'test-result')
          void panel?.webview.postMessage({ type: 'flow:testingChanged' });
        return { ok: true, result };
      }
      case 'ping':
        return {
          ok: true,
          result: {
            protocol: protocol.PROTOCOL_VERSION,
            workspace: workspacePath,
            projectId: currentLinkedProjectId(),
          },
        };

      case 'open':
        openFlowPanel();
        return { ok: true, result: { opened: true, workspace: workspacePath } };

      case 'status':
        return sendWebviewCommand('status', {});

      case 'list': {
        const projectId = await resolveCommandProjectId();
        return sendWebviewCommand('list', { ...request.payload, projectId });
      }

      case 'get': {
        const projectId = await resolveCommandProjectId();
        return sendWebviewCommand('get', { ...request.payload, projectId });
      }

      case 'apply': {
        const projectId = await resolveCommandProjectId();
        let backupPath = null;
        let backupError = null;

        // A real apply gets a portable backup in Flow's app-data directory
        // first. Dry runs, reads, and previews never write anything.
        if (request.payload.dryRun !== true && projectId) {
          try {
            const snapshot = await sendWebviewCommand(
              'snapshot',
              { projectId },
              { timeoutMs: APPLY_TIMEOUT_MS },
            );
            if (snapshot && snapshot.ok && snapshot.result && snapshot.result.backup) {
              try {
                backupPath = protocol.writeProjectBackup(
                  appDataDir,
                  projectId,
                  snapshot.result.backup,
                );
              } catch (error) {
                backupError = errorText(error);
              }
            } else {
              backupError =
                (snapshot && snapshot.errors && snapshot.errors[0]) ||
                'Could not create a pre-apply backup.';
            }
          } catch (error) {
            backupError = errorText(error);
          }
        }

        const response = await sendWebviewCommand(
          'apply',
          { ...request.payload, projectId },
          { timeoutMs: APPLY_TIMEOUT_MS },
        );
        if (response && response.result && typeof response.result === 'object') {
          response.result.backupPath = backupPath;
          response.result.backupError = backupError;
        }
        return response;
      }

      case 'link': {
        if (!workspaceKey || !workspacePath || !workspaceName) {
          return {
            ok: false,
            errors: ['Open a folder or workspace before linking a Flow project.'],
          };
        }
        const status = await sendWebviewCommand('status', {});
        const active =
          status && status.ok && status.result ? status.result.activeProjectId : null;
        if (typeof active !== 'string' || !active) {
          return { ok: false, errors: ['There is no active Flow project to link.'] };
        }
        const entry = protocol.setWorkspaceEntry(appDataDir, workspaceKey, {
          projectId: active,
          workspacePath,
          name: workspaceName,
        });
        // Keep the open webview in sync so it re-indexes the newly linked
        // project for Quick Access without requiring a window reload.
        if (panel) {
          void panel.webview.postMessage({
            type: 'flow:workspaceLinked',
            projectId: entry.projectId,
          });
        }
        return {
          ok: true,
          result: { projectId: entry.projectId, workspacePath },
        };
      }

      default:
        return {
          ok: false,
          errors: [`Unknown command "${request.command}".`],
        };
    }
  }

  function safeCommand(action) {
    Promise.resolve()
      .then(action)
      .catch((error) => {
        vscode.window.showErrorMessage(errorText(error));
      });
  }

  let setupChannel = null;
  function getSetupChannel() {
    if (!setupChannel) {
      setupChannel = vscode.window.createOutputChannel('Flow Setup');
      context.subscriptions.push(setupChannel);
    }
    return setupChannel;
  }

  async function runSetup() {
    const channel = getSetupChannel();

    // One command installs everything; the picker decides which assistants get
    // the integration. Both come pre-selected, so Enter keeps the old behavior.
    const picked = await vscode.window.showQuickPick(
      setup.listAgents().map((agent) => ({ ...agent, picked: true })),
      {
        canPickMany: true,
        title: 'Flow setup',
        placeHolder:
          'Install the terminal CLI, then choose the assistants to connect.',
      },
    );
    const agents = (Array.isArray(picked) ? picked : [picked])
      .filter(Boolean)
      .map((item) => item.id);
    if (agents.length === 0) return;

    channel.show(true);
    channel.appendLine('Flow setup started.');
    channel.appendLine(`Workspace: ${workspacePath || '(none)'}`);
    channel.appendLine(`App data: ${appDataDir}`);
    channel.appendLine(`Assistants: ${agents.join(', ')}`);

    const result = await setup.setupAll({
      extensionPath: context.extensionPath,
      appDataDir,
      workspacePath,
      agents,
      env: process.env,
      platform: process.platform,
      execFileImpl: require('child_process').execFile,
    });

    if (workspacePath) {
      openFlowPanel();
      try {
        await waitForPanelReady(15_000);
      } catch {
        /* the summary still reports the remaining steps */
      }
    }

    const metaById = new Map(
      setup.listAgents().map((agent) => [agent.id, agent]),
    );
    const lines = [];
    if (result.cli.ok) {
      lines.push(`Terminal CLI: installed at ${result.cli.shimPath}.`);
      if (!result.cli.nodeFound) {
        lines.push('Node.js was not found on PATH; install Node.js 20 or newer.');
      }
      if (!result.cli.onPath) {
        lines.push(`Add ${result.cli.installDir} to PATH.`);
      }
      if (result.cli.shadowedBy) {
        lines.push(
          `CLI warning: ${result.cli.shadowedBy} appears earlier in PATH and will be used instead. Remove it or reorder PATH.`,
        );
      }
    } else if (result.cli.conflict) {
      lines.push(
        'Terminal CLI: skipped because a different "flow" command already exists.',
      );
    } else {
      lines.push(
        `Terminal CLI: failed (${
          (result.cli.errors && result.cli.errors[0]) || 'unknown error'
        }).`,
      );
    }

    for (const agentId of result.agents) {
      const meta = metaById.get(agentId);
      const integration = result.integrations[agentId];
      if (integration.install.ok) {
        lines.push(
          integration.upgraded
            ? `${meta.label} ${meta.fileNoun}: updated.`
            : `${meta.label} ${meta.fileNoun}: installed.`,
        );
      } else if (integration.conflict) {
        lines.push(
          `${meta.label} ${meta.fileNoun}: skipped because existing files were not created by Flow.`,
        );
      } else {
        lines.push(`${meta.label} ${meta.fileNoun}: failed.`);
      }

      const mcp = integration.mcp;
      switch (mcp.status) {
        case 'added':
          lines.push(`${meta.label} MCP: registered (user scope).`);
          break;
        case 'already':
          lines.push(`${meta.label} MCP: already registered.`);
          break;
        case meta.missingStatus:
          lines.push(
            `${meta.label} MCP: the ${meta.label} CLI was not found; register later with the copied command.`,
          );
          break;
        case 'cli-missing':
          lines.push(
            `${meta.label} MCP: skipped because the terminal CLI was not installed.`,
          );
          break;
        case 'failed':
          lines.push(
            `${meta.label} MCP: registration failed. ${mcp.detail || 'Run the copied command manually.'}`,
          );
          break;
        default:
          break;
      }
    }

    if (workspacePath) {
      lines.push('Flow project: linked to this workspace.');
    } else {
      lines.push('Open a folder in VS Code to link a Flow project.');
    }

    channel.appendLine('');
    channel.appendLine(lines.join('\n'));
    channel.appendLine('');

    const pendingCommands = result.agents
      .map((agentId) => result.integrations[agentId].mcp)
      .filter(
        (mcp) =>
          mcp.command && mcp.status !== 'added' && mcp.status !== 'already',
      )
      .map((mcp) => mcp.command);

    const actions = [];
    if (pendingCommands.length === 1) actions.push('Copy MCP command');
    if (pendingCommands.length > 1) actions.push('Copy MCP commands');
    if (result.cli.ok && !result.cli.onPath) actions.push('Copy PATH line');
    actions.push('Show details');

    const choice = await vscode.window.showInformationMessage(
      lines.join('\n'),
      ...actions,
    );
    if (choice === 'Copy MCP command') {
      await vscode.env.clipboard.writeText(pendingCommands[0]);
    } else if (choice === 'Copy MCP commands') {
      await vscode.env.clipboard.writeText(pendingCommands.join('\n'));
    } else if (choice === 'Copy PATH line') {
      await vscode.env.clipboard.writeText(result.cli.pathCommand);
    } else if (choice === 'Show details') {
      channel.show(true);
    }
  }

  async function offerSetup() {
    if (!workspacePath) return;
    if (context.globalState.get(SETUP_PROMPT_KEY)) return;
    await context.globalState.update(SETUP_PROMPT_KEY, true);

    const state = setup.isSetupComplete({
      appDataDir,
      env: process.env,
      platform: process.platform,
    });
    if (state.complete) return;

    const choice = await vscode.window.showInformationMessage(
      'Set up the Flow terminal CLI and assistant integrations automatically?',
      'Set Up',
      'Not Now',
    );
    if (choice === 'Set Up') {
      await vscode.commands.executeCommand('flow.setupEverything');
    }
  }

  if (workspacePath) {
    try {
      protocol.ensurePrivateDir(appDataDir);
      commandServer = new CommandServer({
        workspacePath,
        appDataDir,
        handler: handleCommand,
      });
      context.subscriptions.push({
        dispose: () => {
          void commandServer?.dispose();
        },
      });
      commandServer
        .start()
        .then(() => commandServer.drainQueue())
        .catch((error) => {
          console.error('Flow command server did not start:', error);
        });
    } catch (error) {
      console.error('Flow command server is unavailable:', error);
    }
  }

  // Quick Access works from the host-side cached index, so it stays available
  // while the Flow webview is closed. The webview refreshes the cache whenever
  // the linked project changes.
  if (workspacePath) {
    quickAccessIndex = restoreQuickAccessIndex();
    quickAccessNodes = quickAccess.buildNodeMap(quickAccessIndex);
    // A persistent bottom-right status-bar button is more discoverable than
    // the editor-title icon for users who do not use the Command Palette.
    quickAccessStatus = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Right,
      100,
    );
    quickAccessStatus.name = 'Flow Quick Access';
    quickAccessStatus.command = 'flow.openDocumentation';
    quickAccessStatus.show();
    context.subscriptions.push(quickAccessStatus);
    void updateQuickAccessContext();
    context.subscriptions.push(
      vscode.window.onDidChangeActiveTextEditor(() => {
        void updateQuickAccessContext();
      }),
    );
  } else {
    void vscode.commands.executeCommand(
      'setContext',
      QUICK_ACCESS_CONTEXT_KEY,
      false,
    );
  }

  context.subscriptions.push(
    vscode.window.onDidChangeActiveColorTheme(() => {
      if (panel) {
        void panel.webview.postMessage({
          type: 'flow:hostTheme',
          theme: hostFlowTheme(),
        });
      }
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('flow.open', () => {
      openFlowPanel();
      void offerSetup();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('flow.clean', async () => {
      if (cleanPromptOpen) return;
      cleanPromptOpen = true;
      let prepared = false;
      let backupFolder;
      try {
        const choices = [
          { title: 'Back Up and Keep Data', backup: true, keep: true },
          { title: 'Keep Data', keep: true },
          { title: 'Back Up and Delete Data', backup: true },
          { title: 'Delete Data' },
        ];
        const choice = await vscode.window.showWarningMessage('Uninstall Flow and clean this installation?', {
          modal: true,
          detail: 'Removes the Flow extension, CLI, Claude skill, help command and MCP registration. Delete Data also erases all projects in this editor database, workspace links, history, test cases and saved backups. Close other Flow windows before continuing.',
        }, ...choices);
        if (!choice) return;
        let destination;
        if (choice.backup) {
          const folders = await vscode.window.showOpenDialog({
            title: 'Choose a folder for the Flow backup', canSelectFolders: true,
            canSelectFiles: false, canSelectMany: false, openLabel: 'Save Backup Here',
          });
          if (!folders?.length) return;
          destination = folders[0].fsPath;
          if (protocol.isInsideWorkspace(fs.realpathSync(context.extensionPath), fs.realpathSync(destination))) {
            throw new Error('Choose a backup folder outside the Flow extension directory.');
          }
        }
        cleaning = true;
        async function run(command, payload = {}) {
          const response = await sendWebviewCommand(command, payload);
          if (!response?.ok) throw new Error(response?.errors?.join(' ') || 'Flow database operation failed.');
          return response.result;
        }
        prepared = !!panel || !!destination || !choice.keep;
        const snapshot = prepared && await run('prepareClean', { backup: !!destination });
        await recordHistory.flush();
        const files = choice.keep && !destination ? [] : clean.dataFiles(appDataDir);
        if (destination) {
          if (snapshot?.format !== 'flow-backup' || !Array.isArray(snapshot.projects)) throw new Error('Invalid project backup.');
          fs.mkdirSync(appDataDir, { recursive: true, mode: 0o700 });
          backupFolder = await clean.backupData(appDataDir, destination, snapshot, files);
        }
        await clean.removeMcp(appDataDir);
        if (!choice.keep) {
          try {
            await run('clearDatabase');
          } finally {
            // Reopen with a fresh database connection if cleanup must be retried.
            panel?.dispose();
            prepared = false;
          }
        }
        panel?.dispose();
        prepared = false;
        await commandServer?.dispose();
        await shareServer.dispose();
        clean.removeFiles(appDataDir, choice.keep ? [] : files);
        await context.workspaceState.update(QUICK_ACCESS_INDEX_KEY, undefined);
        await context.globalState.update(THEME_STATE_KEY, undefined);
        await context.globalState.update(SETUP_PROMPT_KEY, undefined);
        await vscode.commands.executeCommand('workbench.extensions.uninstallExtension', context.extension.id);
        void vscode.window.showInformationMessage(
          'Flow cleanup finished. Reload the window to finish uninstalling.' + (backupFolder ? ' Backup: ' + backupFolder : ''),
        );
      } catch (error) {
        if (prepared && panel) await sendWebviewCommand('cancelClean', {}).catch(() => {});
        void vscode.window.showErrorMessage('Flow cleanup stopped. ' + errorText(error) + (backupFolder ? ' Backup: ' + backupFolder : ''));
      } finally {
        cleaning = false;
        cleanPromptOpen = false;
      }
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('flow.openDocumentation', () =>
      safeCommand(openDocumentationForActiveFile),
    ),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('flow.openDocumentHistory', () => safeCommand(async () => {
      const id = currentLinkedProjectId();
      const directory = id && historyDirectory(appDataDir, id);
      if (!directory || !fs.existsSync(path.join(directory, '.git', 'HEAD'))) {
        vscode.window.showInformationMessage('Open Flow in a linked workspace to start its local documentation history.');
        return;
      }
      const uri = vscode.Uri.file(directory);
      if (!await vscode.env.openExternal(uri)) await vscode.commands.executeCommand('revealFileInOS', uri);
    })),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('flow.openDataFolder', () =>
      safeCommand(openDataFolder),
    ),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('flow.showChangelog', () =>
      safeCommand(async () => {
        const changelogPath = resolveChangelogPath(context.extensionPath);
        if (!changelogPath) {
          void vscode.window.showInformationMessage(
            'The Flow changelog is not included in this installation.',
          );
          return;
        }
        const uri = vscode.Uri.file(changelogPath);
        try {
          await vscode.commands.executeCommand('markdown.showPreview', uri);
        } catch {
          // The built-in Markdown preview is unavailable; still show the file.
          await vscode.window.showTextDocument(uri, { preview: true });
        }
      }),
    ),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('flow.setupEverything', () =>
      safeCommand(runSetup),
    ),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('flow.linkWorkspace', async () => {
      if (!workspacePath) {
        vscode.window.showWarningMessage(
          'Open a folder or workspace before linking a Flow project.',
        );
        return;
      }
      openFlowPanel();
      try {
        const response = await handleCommand({
          id: protocol.randomId('link'),
          command: 'link',
          workspace: workspacePath,
          payload: {},
        });
        if (response.ok) {
          vscode.window.showInformationMessage(
            'Linked this workspace to the active Flow project.',
          );
        } else {
          vscode.window.showErrorMessage(
            (response.errors && response.errors[0]) ||
              'Could not link the workspace.',
          );
        }
      } catch (error) {
        vscode.window.showErrorMessage(errorText(error));
      }
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('flow.installCli', () => safeCommand(async () => {
      let result = installer.installCli({
        extensionPath: context.extensionPath,
        appDataDir,
      });

      if (!result.ok && result.conflict) {
        const choice = await vscode.window.showWarningMessage(
          result.errors && result.errors[0]
            ? result.errors[0]
            : 'A different "flow" command already exists.',
          { modal: false },
          'Overwrite',
        );
        if (choice !== 'Overwrite') return;
        result = installer.installCli({
          extensionPath: context.extensionPath,
          appDataDir,
          force: true,
        });
      }

      if (!result.ok) {
        vscode.window.showErrorMessage(
          (result.errors && result.errors[0]) ||
            'Could not install the Flow terminal CLI.',
        );
        return;
      }

      const lines = [`Installed the flow command at ${result.shimPath}.`];
      if (!result.nodeFound) {
        lines.push(
          'Node.js was not found on PATH. Install Node.js 20 or newer; the CLI runs on Node.',
        );
      }
      if (!result.onPath) {
        lines.push(result.pathHint, result.pathCommand);
      } else {
        lines.push('Open a new terminal and run: flow status');
      }
      if (result.shadowedBy) {
        lines.push(
          `Another "flow" command at ${result.shadowedBy} appears earlier in PATH. Remove it (for example with npm unlink -g flow-docs) or reorder PATH.`,
        );
      }

      const actions = [];
      if (!result.onPath) actions.push('Copy PATH line');
      if (result.mcpCommand) actions.push('Copy MCP command');
      const choice = await vscode.window.showInformationMessage(
        lines.join('\n'),
        ...actions,
      );
      if (choice === 'Copy PATH line') {
        await vscode.env.clipboard.writeText(result.pathCommand);
      } else if (choice === 'Copy MCP command') {
        await vscode.env.clipboard.writeText(result.mcpCommand);
      }
    })),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('flow.installClaudeIntegration', () => safeCommand(async () => {
      let result = installer.installClaudeIntegration();
      if (!result.ok && result.conflict) {
        const choice = await vscode.window.showWarningMessage(
          `Flow Claude files already exist:\n${result.files.join('\n')}\nOverwrite them?`,
          { modal: false },
          'Overwrite',
        );
        if (choice !== 'Overwrite') return;
        result = installer.installClaudeIntegration({ force: true });
      }
      if (!result.ok) {
        vscode.window.showErrorMessage(
          'Could not install the Flow Claude Code skill.',
        );
        return;
      }

      const command = installer.mcpCommandFor({ appDataDir });
      const nodeFound = Boolean(
        installer.nodeExecutableOnPath(process.env.PATH, process.platform),
      );
      const lines = [
        `Installed the Flow skill and /flow-help command in ${result.claudeHome}.`,
        'Restart Claude Code to load them.',
        'Register the MCP server with:',
        command,
      ];
      if (!nodeFound) {
        lines.push(
          'Node.js was not found on PATH. Install Node.js 20 or newer before using the CLI or MCP server.',
        );
      }
      lines.push('If the flow command is missing, run Flow: Install Terminal CLI first.');

      const choice = await vscode.window.showInformationMessage(
        lines.join('\n'),
        'Copy MCP command',
      );
      if (choice === 'Copy MCP command') {
        await vscode.env.clipboard.writeText(command);
      }
    })),
  );
}

function getWebviewHtml(context, webview, bootstrap) {
  const webviewRoot = vscode.Uri.joinPath(
    context.extensionUri,
    '.flow-extension',
    'webview',
  );
  const indexPath = path.join(
    context.extensionPath,
    '.flow-extension',
    'webview',
    'index.html',
  );
  let html = fs.readFileSync(indexPath, 'utf8');

  html = html.replace(
    /(src|href)="([^"]+)"/g,
    (match, attribute, resourcePath) => {
      if (/^(?:[a-z]+:|\/\/|#)/i.test(resourcePath) || resourcePath.startsWith('data:')) {
        return match;
      }

      const uri = webview.asWebviewUri(
        vscode.Uri.joinPath(webviewRoot, resourcePath.replace(/^\.?\//, '')),
      );
      return `${attribute}="${uri.toString()}"`;
    },
  );

  const nonce = getNonce();
  html = html.replace(
    '<head>',
    `<head>
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} data: blob:; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}' ${webview.cspSource}; font-src ${webview.cspSource}; connect-src ${webview.cspSource} https://tokenharbor.ai;">
    <script>window.__FLOW_THEME_BOOTSTRAP__ = ${
      JSON.stringify(bootstrap).replace(/</g, '\\u003c')
    };
    window.__FLOW_WORKSPACE__ = ${
      JSON.stringify(bootstrap.workspace).replace(/</g, '\\u003c')
    };</script>`,
  );
  html = html.replace(/<script(?![^>]*\bnonce=)/g, `<script nonce="${nonce}"`);

  return html;
}

function getNonce() {
  let text = '';
  const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  for (let i = 0; i < 32; i += 1) {
    text += possible.charAt(Math.floor(Math.random() * possible.length));
  }
  return text;
}

function deactivate() {}

module.exports = { activate, deactivate };
