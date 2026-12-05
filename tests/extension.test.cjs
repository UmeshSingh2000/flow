'use strict';

/**
 * Extension-host integration test with a mocked `vscode` module. Exercises the
 * real command server, workspace linking, webview bootstrap, and command
 * routing without launching VS Code.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const protocol = require('../src/extension/protocol.cjs');

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function sendRequest(socketPath, request) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(socketPath);
    let buffer = '';
    socket.setEncoding('utf8');
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error('Timed out waiting for the extension host.'));
    }, 5000);
    socket.on('connect', () => socket.write(`${JSON.stringify(request)}\n`));
    socket.on('data', (chunk) => {
      buffer += chunk;
      const index = buffer.indexOf('\n');
      if (index === -1) return;
      clearTimeout(timer);
      try {
        resolve(JSON.parse(buffer.slice(0, index)));
      } catch (error) {
        reject(error);
      }
      socket.end();
    });
    socket.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

function waitFor(check, timeoutMs = 3000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      let value = false;
      try {
        value = check();
      } catch {
        value = false;
      }
      if (value) resolve(value);
      else if (Date.now() - started > timeoutMs) reject(new Error('Timed out.'));
      else setTimeout(tick, 20);
    };
    tick();
  });
}

test('extension host links the workspace and routes commands to the webview', async (t) => {
  const workspace = tempDir('flow-ext-ws-');
  const dataDir = tempDir('flow-ext-data-');
  const extensionPath = tempDir('flow-ext-root-');
  const webviewDir = path.join(extensionPath, '.flow-extension', 'webview');
  fs.mkdirSync(path.join(webviewDir, 'assets'), { recursive: true });
  fs.writeFileSync(
    path.join(webviewDir, 'index.html'),
    '<!doctype html><html><head></head><body><div id="root"></div><script type="module" src="./assets/app.js"></script></body></html>',
  );
  fs.writeFileSync(path.join(webviewDir, 'assets', 'app.js'), 'console.log(1);');
  process.env.FLOW_DATA_DIR = dataDir;

  const commands = new Map();
  const sentToWebview = [];
  const openedFolders = [];
  const openedSources = [];
  const errorMessages = [];
  const infoMessages = [];
  const warningMessages = [];
  const clipboardWrites = [];
  const quickPicks = [];
  const contextKeys = new Map();
  const workspaceStateValues = new Map();
  const statusBarItems = [];
  const activeEditorHandlers = [];
  let activeTextEditor = null;
  let webviewHandler = null;

  const panel = {
    webview: {
      html: '',
      cspSource: 'vscode-resource:',
      onDidReceiveMessage(handler) {
        webviewHandler = handler;
        return { dispose() {} };
      },
      postMessage(message) {
        sentToWebview.push(message);
        if (message.type === 'flow:command') {
          setTimeout(() => {
            let result;
            if (message.command === 'snapshot') {
              result = {
                projectId: 'p_test',
                backup: {
                  format: 'flow-backup',
                  version: 4,
                  exportedAt: new Date().toISOString(),
                  projects: [],
                },
              };
            } else if (message.command === 'apply') {
              result = {
                ok: true,
                dryRun: message.payload.dryRun === true,
                errors: [],
                changes: [],
                summary: { created: 0, updated: 0, unchanged: 0, connected: 0 },
                projectId: 'p_test',
                persisted: true,
              };
            } else {
              result = {
                activeProjectId: 'p_test',
                activeProjectName: 'Test',
                workspaceProjectId: 'p_test',
                projectCount: 1,
                nodeCount: 1,
                connectionCount: 0,
                storageKind: 'IndexedDB',
                persistent: true,
                storageWarning: null,
                saveState: 'saved',
                projects: [{ id: 'p_test', name: 'Test' }],
              };
            }
            webviewHandler?.({
              type: 'flow:commandResult',
              requestId: message.requestId,
              ok: true,
              result,
            });
          }, 0);
        }
        return Promise.resolve(true);
      },
      asWebviewUri(uri) {
        return { toString: () => `mock://${uri.fsPath || 'resource'}` };
      },
    },
    reveal() {},
    onDidDispose() {
      return { dispose() {} };
    },
  };

  const vscodeMock = {
    ViewColumn: { One: 1, Active: -1 },
    ColorThemeKind: { Light: 1, HighContrastLight: 2, Dark: 3 },
    StatusBarAlignment: { Left: 1, Right: 2 },
    Position: class Position {
      constructor(line, character) {
        this.line = line;
        this.character = character;
      }
    },
    Range: class Range {
      constructor(start, end) {
        this.start = start;
        this.end = end;
      }
    },
    Uri: {
      file(fsPath) {
        return { fsPath };
      },
      joinPath(base, ...parts) {
        return { fsPath: [base && base.fsPath, ...parts].filter(Boolean).join('/') };
      },
    },
    env: {
      clipboard: {
        writeText: async (text) => {
          clipboardWrites.push(text);
        },
      },
      openExternal: async (uri) => {
        openedFolders.push(uri.fsPath);
        return true;
      },
    },
    commands: {
      registerCommand(name, handler) {
        commands.set(name, handler);
        return { dispose() {} };
      },
      executeCommand: async (command, ...args) => {
        if (command === 'setContext') {
          contextKeys.set(args[0], args[1]);
        }
        return undefined;
      },
    },
    window: {
      activeColorTheme: { kind: 3 },
      get activeTextEditor() {
        return activeTextEditor;
      },
      createWebviewPanel() {
        setTimeout(() => {
          webviewHandler?.({
            type: 'flow:workspaceProject',
            projectId: 'p_test',
            workspaceName: null,
          });
          webviewHandler?.({ type: 'flow:commandsReady' });
        }, 10);
        return panel;
      },
      onDidChangeActiveColorTheme() {
        return { dispose() {} };
      },
      onDidChangeActiveTextEditor(handler) {
        activeEditorHandlers.push(handler);
        return { dispose() {} };
      },
      createStatusBarItem(alignment, priority) {
        const item = {
          alignment,
          priority,
          name: '',
          text: '',
          tooltip: '',
          command: '',
          shown: false,
          show() {
            this.shown = true;
          },
          hide() {
            this.shown = false;
          },
          dispose() {},
        };
        statusBarItems.push(item);
        return item;
      },
      showInformationMessage: async (message) => {
        infoMessages.push(String(message));
        return undefined;
      },
      showWarningMessage: async (message) => {
        warningMessages.push(String(message));
        return undefined;
      },
      showErrorMessage: (message) => {
        errorMessages.push(String(message));
      },
      showQuickPick: async (items, options) => {
        quickPicks.push(items);
        if (options && options.canPickMany) return [items[0]];
        return items[0];
      },
      showTextDocument: async (document, options) => {
        openedSources.push({ document, options });
        return {};
      },
    },
    workspace: {
      workspaceFolders: [{ uri: { fsPath: workspace } }],
      getWorkspaceFolder(uri) {
        const candidate = path.resolve(uri.fsPath);
        const relative = path.relative(workspace, candidate);
        if (relative.startsWith('..') || path.isAbsolute(relative)) return undefined;
        return { uri: { fsPath: workspace } };
      },
      asRelativePath(uri) {
        return path.relative(workspace, uri.fsPath).split(path.sep).join('/');
      },
      openTextDocument: async (uri) => {
        const content = fs.readFileSync(uri.fsPath, 'utf8');
        const lines = content.split('\n');
        return {
          uri,
          lineCount: lines.length,
          lineAt(index) {
            return { range: { end: { line: index, character: lines[index].length } } };
          },
        };
      },
    },
  };

  const originalLoad = Module._load;
  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === 'vscode') return vscodeMock;
    return originalLoad.call(this, request, parent, isMain);
  };
  t.after(() => {
    Module._load = originalLoad;
  });

  const extension = require('../src/extension/extension.cjs');
  const context = {
    extensionPath,
    extensionUri: { fsPath: extensionPath },
    subscriptions: [],
    globalState: {
      get: () => undefined,
      update: async () => {},
    },
    workspaceState: {
      get: (key) => workspaceStateValues.get(key),
      update: async (key, value) => {
        if (value === undefined) workspaceStateValues.delete(key);
        else workspaceStateValues.set(key, value);
      },
    },
  };
  t.after(() => {
    for (const disposable of context.subscriptions) {
      try {
        disposable.dispose();
      } catch {
        /* ignore */
      }
    }
  });

  // An installed (older) stable CLI copy means activation refreshes it, and
  // the webview bootstrap must surface the update so users restart Claude Code.
  fs.writeFileSync(
    path.join(extensionPath, 'package.json'),
    JSON.stringify({ name: 'flow-test', version: '9.9.9' }),
  );
  fs.mkdirSync(path.join(extensionPath, 'cli'), { recursive: true });
  fs.writeFileSync(path.join(extensionPath, 'cli', 'flow.mjs'), '// bundled cli');
  fs.mkdirSync(path.join(extensionPath, 'src', 'extension'), { recursive: true });
  fs.writeFileSync(path.join(extensionPath, 'src', 'extension', 'androidCaseFields.json'), '{}');
  fs.writeFileSync(path.join(extensionPath, 'src', 'extension', 'androidTesting.cjs'), '// bundled Android actions');
  fs.writeFileSync(
    path.join(extensionPath, 'src', 'extension', 'protocol.cjs'),
    '// bundled protocol',
  );
  fs.writeFileSync(
    path.join(extensionPath, 'src', 'extension', 'claudeIntegration.cjs'),
    '// bundled skill',
  );
  fs.mkdirSync(path.join(dataDir, 'tools', 'cli'), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'tools', 'cli', 'flow.mjs'), '// old copy');
  fs.writeFileSync(
    path.join(dataDir, 'tools', 'package.json'),
    JSON.stringify({ name: 'flow-docs-cli', version: '0.0.1' }),
  );

  // Quick Access must survive an extension restart: the host restores the
  // last synchronized index from workspace state before the webview opens.
  const key = protocol.workspaceKey(workspace);
  protocol.setWorkspaceEntry(dataDir, key, {
    projectId: 'p_test',
    workspacePath: workspace,
    name: 'Test',
  });
  workspaceStateValues.set('flow.quickAccessIndex', {
    version: 1,
    projectId: 'p_test',
    projectName: 'Test',
    updatedAt: new Date().toISOString(),
    nodes: [
      {
        id: 'n_restored',
        title: 'Restored',
        description: '',
        markdown: '## Restored',
        details: {},
        sourceFiles: ['src/example.ts'],
      },
    ],
  });
  activeTextEditor = {
    document: {
      uri: { scheme: 'file', fsPath: path.join(workspace, 'src', 'example.ts') },
    },
  };

  extension.activate(context);
  await waitFor(() => contextKeys.get('flow.hasDocumentation') === true);
  assert.equal(statusBarItems.length, 1);
  assert.equal(statusBarItems[0].command, 'flow.openDocumentation');
  assert.equal(statusBarItems[0].shown, true);
  assert.match(statusBarItems[0].text, /Flow/);
  assert.match(statusBarItems[0].tooltip, /Restored/);
  assert.ok(commands.has('flow.open'));
  assert.ok(commands.has('flow.openDataFolder'));
  assert.ok(commands.has('flow.clean'));
  await commands.get('flow.clean')();
  assert.match(warningMessages.at(-1), /Uninstall Flow/);
  assert.equal(webviewHandler, null);
  assert.ok(commands.has('flow.linkWorkspace'));
  assert.ok(commands.has('flow.installCli'));
  assert.ok(commands.has('flow.installClaudeIntegration'));
  assert.ok(commands.has('flow.setupEverything'));
  assert.ok(commands.has('flow.openDocumentation'));

  // An installed (older) stable CLI copy means activation refreshed it and
  // the webview bootstrap must surface the update so users restart Claude Code.
  fs.writeFileSync(
    path.join(extensionPath, 'package.json'),
    JSON.stringify({ name: 'flow-test', version: '9.9.9' }),
  );
  fs.mkdirSync(path.join(dataDir, 'tools', 'cli'), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'tools', 'cli', 'flow.mjs'), '// old copy');
  fs.writeFileSync(
    path.join(dataDir, 'tools', 'package.json'),
    JSON.stringify({ name: 'flow-docs-cli', version: '0.0.1' }),
  );
  assert.ok(commands.has('flow.installCli'));
  assert.ok(commands.has('flow.installClaudeIntegration'));
  assert.ok(commands.has('flow.setupEverything'));

  const socketPath = protocol.socketPath(dataDir, key);
  await waitFor(() => fs.existsSync(socketPath));

  // The server opens the panel and waits for the mock webview to boot.
  const status = await sendRequest(socketPath, {
    id: 'req_status',
    command: 'status',
    workspace,
  });
  assert.equal(status.ok, true);
  assert.equal(status.result.activeProjectId, 'p_test');

  const entry = protocol.getWorkspaceEntry(dataDir, key);
  assert.equal(entry.projectId, 'p_test');

  assert.match(panel.webview.html, /"supportsTesting":true/);
  await webviewHandler({ type: 'flow:testing', id: 'manual_save', command: 'test-upsert',
    data: { key: 'manual', title: 'Login', steps: 'Tap login', expected: 'Home screen' } });
  const reply = sentToWebview.find(message => message.id === 'manual_save');
  assert.equal(reply.type, 'flow:testingReply');
  assert.equal(reply.result.key, 'manual');
  await webviewHandler({ type: 'flow:testing', id: 'manual_list', command: 'test-list' });
  assert.equal(sentToWebview.find(message => message.id === 'manual_list').result[0].title, 'Login');

  // The Settings item posts this message; the host reveals the app-data dir.
  await webviewHandler({ type: 'flow:openDataFolder' });
  assert.deepEqual(openedFolders, [dataDir]);

  // Annotated Markdown code fences ask the host to open the file and select
  // the referenced lines. Paths are confined to the workspace.
  fs.mkdirSync(path.join(workspace, 'src'), { recursive: true });
  fs.writeFileSync(path.join(workspace, 'src', 'example.ts'), 'one\ntwo\nthree\n');
  await webviewHandler({ type: 'flow:historyRead', id: 'p_test', requestId: 'history_empty' });
  await waitFor(() => sentToWebview.some(entry => entry.requestId === 'history_empty'));
  assert.deepEqual(sentToWebview.find(entry => entry.requestId === 'history_empty'),
    { type: 'flow:historyReply', requestId: 'history_empty', result: [] });

  for (const projectId of ['p_test', 'p_unlinked']) {
    const requestId = 'hash_' + projectId;
    await webviewHandler({
      type: 'flow:sourceHashes', projectId, requestId, files: ['src/example.ts'],
    });
    await waitFor(() => sentToWebview.some(entry => entry.requestId === requestId));
    const reply = sentToWebview.find(entry => entry.requestId === requestId);
    assert.equal(reply.type, 'flow:sourceHashesResult');
    if (projectId === 'p_test') {
      assert.equal(reply.entries[0][0], 'src/example.ts');
      assert.match(reply.entries[0][1], /^[0-9a-f]{64}$/);
    } else {
      assert.match(reply.error, /no longer linked/);
    }
  }
  await webviewHandler({
    type: 'flow:openSourceFile',
    requestId: 'src_1',
    path: 'src/example.ts',
    startLine: 2,
    endLine: 3,
  });
  await waitFor(() => openedSources.length === 1);
  assert.equal(
    openedSources[0].document.uri.fsPath,
    fs.realpathSync(path.join(workspace, 'src', 'example.ts')),
  );
  assert.equal(openedSources[0].options.selection.start.line, 1);
  assert.equal(openedSources[0].options.selection.start.character, 0);
  assert.equal(openedSources[0].options.selection.end.line, 2);
  assert.equal(openedSources[0].options.preview, false);
  await waitFor(() =>
    sentToWebview.some(
      (entry) => entry.type === 'flow:openSourceResult' && entry.requestId === 'src_1',
    ),
  );
  assert.deepEqual(
    sentToWebview.find(
      (entry) => entry.type === 'flow:openSourceResult' && entry.requestId === 'src_1',
    ),
    { type: 'flow:openSourceResult', requestId: 'src_1', ok: true },
  );

  await webviewHandler({
    type: 'flow:openSourceFile',
    requestId: 'src_2',
    path: '../../etc/passwd',
  });
  await waitFor(() =>
    sentToWebview.some(
      (entry) => entry.type === 'flow:openSourceResult' && entry.requestId === 'src_2',
    ),
  );
  const denied = sentToWebview.find(
    (entry) => entry.type === 'flow:openSourceResult' && entry.requestId === 'src_2',
  );
  assert.ok(denied);
  assert.equal(denied.ok, false);
  assert.match(denied.error, /outside the workspace/i);
  assert.equal(openedSources.length, 1);

  // Quick Access: the webview sends a derived index; the host keeps it for the
  // editor action, including while the Flow panel is closed.
  await webviewHandler({
    type: 'flow:quickAccessIndex',
    version: 1,
    projectId: 'p_test',
    projectName: 'Test',
    updatedAt: new Date().toISOString(),
    nodes: [
      {
        id: 'n_auth',
        title: 'Auth',
        description: 'Handles sign-in',
        markdown: '## Auth\n\nUses tokens.',
        details: { purpose: 'Verify users' },
        sourceFiles: ['src/example.ts'],
      },
      {
        id: 'n_session',
        title: 'Session',
        description: 'Stores sessions',
        markdown: '## Session',
        details: {},
        sourceFiles: ['src/example.ts'],
      },
    ],
  });
  await waitFor(() => workspaceStateValues.has('flow.quickAccessIndex'));

  activeTextEditor = {
    document: {
      uri: { scheme: 'file', fsPath: path.join(workspace, 'src', 'example.ts') },
    },
  };
  for (const handler of activeEditorHandlers) handler(activeTextEditor);
  await waitFor(() => contextKeys.get('flow.hasDocumentation') === true);
  await waitFor(() => /Auth/.test(statusBarItems[0].tooltip));
  assert.equal(statusBarItems[0].shown, true);

  commands.get('flow.openDocumentation')();
  await waitFor(() => clipboardWrites.length === 1);
  const prompt = clipboardWrites[0];
  assert.match(prompt, /PROJECT:\nTest/);
  assert.match(prompt, /FEATURE:\nAuth/);
  assert.match(prompt, /FLOW DOCUMENTATION:\n## Auth\n\nUses tokens\./);
  assert.match(prompt, /Purpose: Verify users/);
  assert.match(prompt, /RELATED SOURCE FILES:\n- src\/example\.ts/);
  assert.match(prompt, /CURRENTLY OPEN FILE:\nsrc\/example\.ts/);
  assert.equal(quickPicks.length, 1);
  assert.equal(quickPicks[0].length, 2);

  await waitFor(() =>
    sentToWebview.some(
      (message) => message.type === 'flow:command' && message.command === 'openNode',
    ),
  );
  const openNode = sentToWebview.find(
    (message) => message.type === 'flow:command' && message.command === 'openNode',
  );
  assert.equal(openNode.payload.projectId, 'p_test');
  assert.equal(openNode.payload.nodeId, 'n_auth');
  await waitFor(() =>
    infoMessages.some((message) => message.includes('Flow documentation opened')),
  );

  const apply = await sendRequest(socketPath, {
    id: 'req_apply',
    command: 'apply',
    workspace,
    payload: {
      ops: [
        {
          op: 'upsert-node',
          key: 'module/auth',
          type: 'module',
          title: 'Auth',
          parent: '@root',
        },
      ],
      dryRun: false,
    },
  });
  assert.equal(apply.ok, true);
  assert.equal(apply.result.projectId, 'p_test');
  assert.ok(apply.result.backupPath);
  assert.equal(fs.existsSync(apply.result.backupPath), true);
  assert.equal(apply.result.backupError, null);

  const applyMessage = sentToWebview.find(
    (message) => message.type === 'flow:command' && message.command === 'apply',
  );
  assert.ok(applyMessage);
  assert.equal(applyMessage.payload.projectId, 'p_test');
  assert.equal(applyMessage.payload.ops.length, 1);

  const bootstrapScript = panel.webview.html;
  assert.match(bootstrapScript, /__FLOW_WORKSPACE__/);
  assert.match(bootstrapScript, /"workspaceName":"/);
  assert.match(bootstrapScript, /"cliUpdate":\{"version":"9\.9\.9"\}/);
});
