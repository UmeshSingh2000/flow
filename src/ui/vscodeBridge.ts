import { deleteFlowDatabase, observeDocumentHistory, readProjectsForCleanup } from '../storage/indexeddb';
import { fetchTokenHarborUsage } from '../ai/tokenHarbor';
import {
  AiUsageError,
  usageFromResponse,
  type AiUsageSnapshot,
} from '../core/aiUsage';
import {
  NODE_TYPES,
  ROOT_REF,
  type FlowNode,
  type Project,
} from '../core/types';
import { buildBackup } from '../core/validation';
import {
  applyTheme,
  flushStorage,
  hasExplicitTheme,
  useFlowStore,
  type Theme,
} from '../state/store';

/**
 * Thin bridge between the Flow app and the VS Code extension host, used only
 * when the app runs inside a webview. It keeps the persisted theme choice in
 * extension state (localStorage is unavailable in webviews) and lets the app
 * follow live VS Code color-theme changes until the user picks a theme.
 */

export interface VsCodeApi {
  postMessage(message: unknown): void;
}

declare global {
  interface Window {
    acquireVsCodeApi?: () => VsCodeApi;
  }
}

let cachedApi: VsCodeApi | null | undefined;

export function getVsCodeApi(): VsCodeApi | null {
  if (cachedApi === undefined) {
    // acquireVsCodeApi may only be called once per webview document.
    cachedApi = typeof window.acquireVsCodeApi === 'function'
      ? window.acquireVsCodeApi()
      : null;
  }
  return cachedApi;
}

/** True only when the app is running inside the VS Code extension webview. */
export function isVsCodeWebview(): boolean {
  return getVsCodeApi() !== null;
}

/** Subscribes to structured messages posted by the extension host. */
export function subscribeHostMessages(
  handler: (data: Record<string, unknown>) => void,
): () => void {
  const listener = (event: MessageEvent) => {
    const data = event.data;
    if (!data || typeof data !== 'object' || Array.isArray(data)) return;
    handler(data as Record<string, unknown>);
  };
  window.addEventListener('message', listener);
  return () => window.removeEventListener('message', listener);
}

/**
 * Ask the extension host to open Flow's application-data folder in the OS file
 * manager. Returns false outside VS Code, where there is no folder to open.
 */
export function openDataFolder(): boolean {
  const api = getVsCodeApi();
  if (!api) return false;
  api.postMessage({ type: 'flow:openDataFolder' });
  return true;
}

interface PendingSourceRequest {
  timer: ReturnType<typeof setTimeout>;
}

const pendingSourceRequests = new Map<string, PendingSourceRequest>();
let sourceRequestCounter = 0;
let sourceRequestListenerInstalled = false;

function ensureSourceRequestListener(): void {
  if (sourceRequestListenerInstalled) return;
  sourceRequestListenerInstalled = true;
  subscribeHostMessages((data) => {
    if (data.type !== 'flow:openSourceResult') return;
    const requestId = typeof data.requestId === 'string' ? data.requestId : '';
    const pending = pendingSourceRequests.get(requestId);
    if (!pending) return;
    clearTimeout(pending.timer);
    pendingSourceRequests.delete(requestId);
    if (data.ok !== true) {
      const message =
        typeof data.error === 'string' && data.error
          ? data.error
          : 'Could not open the source file.';
      useFlowStore.getState().notify(message, 'error');
    }
  });
}

/**
 * Ask the extension host to open a workspace-relative source file and select
 * the given 1-based line range. Does nothing outside VS Code.
 *
 * The host acknowledges with `flow:openSourceResult`. A missing response means
 * the running extension host is older than the webview (a window reload is
 * needed), so the user gets an explicit message instead of a silent failure.
 */
export function openSourceFile(
  sourcePath: string,
  startLine?: number,
  endLine?: number,
): void {
  const api = getVsCodeApi();
  if (!api) return;
  ensureSourceRequestListener();
  sourceRequestCounter += 1;
  const requestId = `src_${Date.now().toString(36)}_${sourceRequestCounter}`;
  const timer = setTimeout(() => {
    pendingSourceRequests.delete(requestId);
    useFlowStore
      .getState()
      .notify(
        'The Flow extension host did not respond. Reload the VS Code window and try again.',
        'error',
      );
  }, 3000);
  pendingSourceRequests.set(requestId, { timer });
  api.postMessage({
    type: 'flow:openSourceFile',
    requestId,
    path: sourcePath,
    ...(typeof startLine === 'number' ? { startLine } : {}),
    ...(typeof endLine === 'number' ? { endLine } : {}),
  });
}

/**
 * Copy text with the host clipboard inside VS Code, or the browser clipboard.
 * Resolves to false when nothing could be written. Guests on a LAN share view
 * the board over plain HTTP, which is not a secure context, so the async
 * Clipboard API does not exist there and the legacy execCommand path runs
 * instead.
 */
export async function copyText(text: string): Promise<boolean> {
  const api = getVsCodeApi();
  if (api) {
    api.postMessage({ type: 'flow:copyText', text });
    return true;
  }
  if (typeof navigator?.clipboard?.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      /* Permission denied or gesture lost; try the legacy path below. */
    }
  }
  return copyViaExecCommand(text);
}

/**
 * Legacy clipboard write for insecure contexts (plain-HTTP LAN shares) where
 * `navigator.clipboard` is unavailable. Runs synchronously within the
 * triggering user gesture, which `document.execCommand('copy')` requires.
 */
function copyViaExecCommand(text: string): boolean {
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  // Keep the helper out of view and out of the layout without display:none,
  // which some browsers refuse to copy from.
  textarea.style.position = 'fixed';
  textarea.style.top = '-1000px';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  textarea.setSelectionRange(0, text.length);
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  }
  document.body.removeChild(textarea);
  return copied;
}

/* ------------------------------------------------------- TokenHarbor usage */

interface PendingUsageRequest {
  resolve: (usage: AiUsageSnapshot) => void;
  reject: (error: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
  cleanup: () => void;
}

const USAGE_TIMEOUT_MS = 15_000;
const pendingUsageRequests = new Map<string, PendingUsageRequest>();
let usageRequestCounter = 0;
let usageListenerInstalled = false;

function ensureUsageListener(): void {
  if (usageListenerInstalled) return;
  usageListenerInstalled = true;
  subscribeHostMessages((data) => {
    if (data.type !== 'flow:tokenHarborUsageResult') return;
    const requestId = typeof data.requestId === 'string' ? data.requestId : '';
    const pending = pendingUsageRequests.get(requestId);
    if (!pending) return;
    pendingUsageRequests.delete(requestId);
    clearTimeout(pending.timer);
    pending.cleanup();
    if (data.ok !== true) {
      pending.reject(
        new AiUsageError(
          typeof data.error === 'string' && data.error
            ? data.error
            : 'Could not load TokenHarbor usage.',
        ),
      );
      return;
    }
    try {
      pending.resolve(
        usageFromResponse(typeof data.status === 'number' ? data.status : 0, data.body),
      );
    } catch (error) {
      pending.reject(error);
    }
  });
}

/**
 * Loads TokenHarbor usage. The CLI allowance endpoint does not send CORS
 * headers, so inside VS Code the request goes through the extension host (Node
 * has no CORS policy). A plain browser uses the direct request and reports the
 * blocked network call as an error.
 */
export function loadTokenHarborUsage(
  apiKey: string,
  signal?: AbortSignal,
): Promise<AiUsageSnapshot> {
  const api = getVsCodeApi();
  if (!api) return fetchTokenHarborUsage(apiKey, signal);
  if (!apiKey) {
    return Promise.reject(
      new AiUsageError('Add your TokenHarbor API key in Settings first.'),
    );
  }

  ensureUsageListener();
  usageRequestCounter += 1;
  const requestId = `usage_${Date.now().toString(36)}_${usageRequestCounter}`;

  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout>;
    const onAbort = () => {
      pendingUsageRequests.delete(requestId);
      clearTimeout(timer);
      cleanup();
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const cleanup = () => signal?.removeEventListener('abort', onAbort);

    timer = setTimeout(() => {
      pendingUsageRequests.delete(requestId);
      cleanup();
      reject(
        new AiUsageError(
          'The Flow extension host did not respond. Reload the VS Code window and try again.',
        ),
      );
    }, USAGE_TIMEOUT_MS);
    pendingUsageRequests.set(requestId, { resolve, reject, timer, cleanup });
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    api.postMessage({ type: 'flow:tokenHarborUsage', requestId, apiKey });
  });
}

/* --------------------------------------------------------------- Changelog */

interface PendingChangelogRequest {
  resolve: (markdown: string) => void;
  reject: (error: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
}

const CHANGELOG_TIMEOUT_MS = 10_000;
const pendingChangelogRequests = new Map<string, PendingChangelogRequest>();
let changelogRequestCounter = 0;
let changelogListenerInstalled = false;
let changelogCache: string | null = null;

function ensureChangelogListener(): void {
  if (changelogListenerInstalled) return;
  changelogListenerInstalled = true;
  subscribeHostMessages((data) => {
    if (data.type !== 'flow:changelogContent' && data.type !== 'flow:changelogError') {
      return;
    }
    const requestId = typeof data.requestId === 'string' ? data.requestId : '';
    const pending = pendingChangelogRequests.get(requestId);
    if (!pending) return;
    pendingChangelogRequests.delete(requestId);
    clearTimeout(pending.timer);
    if (data.type === 'flow:changelogError') {
      pending.reject(
        new Error(
          typeof data.error === 'string' && data.error
            ? data.error
            : 'Could not load the changelog.',
        ),
      );
      return;
    }
    const markdown = typeof data.markdown === 'string' ? data.markdown : '';
    changelogCache = markdown;
    pending.resolve(markdown);
  });
}

/**
 * Reads the packaged CHANGELOG.md through the extension host; the webview
 * cannot read extension files itself. The result is cached for the session.
 */
export function loadChangelog(): Promise<string> {
  if (changelogCache !== null) return Promise.resolve(changelogCache);
  const api = getVsCodeApi();
  if (!api) {
    return Promise.reject(
      new Error('The changelog is available inside the VS Code extension.'),
    );
  }
  ensureChangelogListener();
  changelogRequestCounter += 1;
  const requestId = `changelog_${Date.now().toString(36)}_${changelogRequestCounter}`;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingChangelogRequests.delete(requestId);
      reject(
        new Error(
          'The Flow extension host did not respond. Reload the VS Code window and try again.',
        ),
      );
    }, CHANGELOG_TIMEOUT_MS);
    pendingChangelogRequests.set(requestId, { resolve, reject, timer });
    api.postMessage({ type: 'flow:changelogRead', requestId });
  });
}

export function initThemeBridge(): void {
  const api = getVsCodeApi();
  if (!api) return; // plain browser: localStorage path already handles this.

  let explicit = hasExplicitTheme();
  let applyingHostTheme = false;

  subscribeHostMessages((data) => {
    if (data.type !== 'flow:hostTheme') return;
    if (data.theme !== 'light' && data.theme !== 'dark') return;
    if (explicit) return; // the user's saved choice wins over the host theme.
    const theme = data.theme as Theme;
    applyingHostTheme = true;
    try {
      applyTheme(theme);
      useFlowStore.setState({ theme });
    } finally {
      applyingHostTheme = false;
    }
  });

  useFlowStore.subscribe((state, previous) => {
    if (state.theme === previous.theme || applyingHostTheme) return;
    explicit = true;
    api.postMessage({ type: 'flow:setTheme', theme: state.theme });
  });
}

/* --------------------------------------------------------- terminal commands */

const LIST_LIMIT = 2000;
const MAX_RESULT_BYTES = 6_000_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function projectFor(projectId: unknown): Project | null {
  const state = useFlowStore.getState();
  const id =
    typeof projectId === 'string' && projectId ? projectId : state.activeProjectId;
  return state.projects.find((candidate) => candidate.id === id) ?? null;
}

function resolveNode(project: Project, ref: unknown): FlowNode | null {
  if (typeof ref !== 'string' || !ref.trim()) return null;
  const value = ref.trim();
  if (value === ROOT_REF) {
    return project.nodes.find((node) => node.parentId === null) ?? null;
  }
  return (
    project.nodes.find((node) => node.externalKey === value) ??
    project.nodes.find((node) => node.id === value) ??
    null
  );
}

function nodePath(project: Project, node: FlowNode): string {
  const parts: string[] = [];
  const seen = new Set<string>();
  let current: FlowNode | undefined = node;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    parts.unshift(current.externalKey || current.title);
    current = project.nodes.find((candidate) => candidate.id === current?.parentId);
  }
  return parts.join(' / ');
}

function nodeSummary(project: Project, node: FlowNode, includeMarkdown: boolean) {
  return {
    id: node.id,
    externalKey: node.externalKey ?? null,
    parentId: node.parentId,
    type: node.type,
    title: node.title,
    path: nodePath(project, node),
    description: node.description,
    markdownLength: node.markdown.length,
    imageCount: node.images.length,
    createdAt: node.createdAt,
    updatedAt: node.updatedAt,
    provenance: node.provenance ?? null,
    ...(includeMarkdown
      ? { markdown: node.markdown, details: node.details }
      : {}),
  };
}

function statusResult() {
  const state = useFlowStore.getState();
  const project =
    state.projects.find((candidate) => candidate.id === state.activeProjectId) ?? null;
  return {
    activeProjectId: project?.id ?? null,
    activeProjectName: project?.name ?? null,
    workspaceProjectId: state.workspaceProjectId,
    projectCount: state.projects.length,
    nodeCount: project?.nodes.length ?? 0,
    connectionCount: project?.connections.length ?? 0,
    storageKind: state.storageKind,
    persistent: state.persistent,
    storageWarning: state.storageWarning,
    saveState: state.saveState,
    projects: state.projects.map((candidate) => ({
      id: candidate.id,
      name: candidate.name,
      nodeCount: candidate.nodes.length,
      connectionCount: candidate.connections.length,
      updatedAt: candidate.updatedAt,
    })),
  };
}

function listResult(payload: Record<string, unknown>) {
  const project = projectFor(payload.projectId);
  if (!project) return { ok: false as const, errors: ['No Flow project is open.'] };
  const type = typeof payload.type === 'string' ? payload.type : null;
  if (type && !(NODE_TYPES as readonly string[]).includes(type)) {
    return {
      ok: false as const,
      errors: [`Unknown node type "${type}".`],
    };
  }
  const includeMarkdown = payload.includeMarkdown === true;
  const nodes = project.nodes
    .filter((node) => !type || node.type === type)
    .slice(0, LIST_LIMIT)
    .map((node) => nodeSummary(project, node, includeMarkdown));
  return {
    ok: true as const,
    result: {
      projectId: project.id,
      projectName: project.name,
      total: project.nodes.length,
      returned: nodes.length,
      truncated: nodes.length === LIST_LIMIT && project.nodes.length > LIST_LIMIT,
      nodes,
    },
  };
}

function getResult(payload: Record<string, unknown>) {
  const project = projectFor(payload.projectId);
  if (!project) return { ok: false as const, errors: ['No Flow project is open.'] };
  const nodeId = typeof payload.nodeId === 'string' ? payload.nodeId.trim() : '';
  const ref = nodeId || payload.ref || payload.externalKey || payload.id || ROOT_REF;
  const node = nodeId
    ? project.nodes.find((candidate) => candidate.id === nodeId)
    : resolveNode(project, ref);
  if (!node) {
    return { ok: false as const, errors: [`No node matches "${String(ref)}".`] };
  }
  const connections = project.connections
    .filter(
      (connection) => connection.source === node.id || connection.target === node.id,
    )
    .map((connection) => ({
      id: connection.id,
      source: connection.source,
      sourceKey:
        project.nodes.find((candidate) => candidate.id === connection.source)
          ?.externalKey ?? connection.source,
      target: connection.target,
      targetKey:
        project.nodes.find((candidate) => candidate.id === connection.target)
          ?.externalKey ?? connection.target,
      type: connection.type,
      label: connection.label,
    }));
  return {
    ok: true as const,
    result: {
      projectId: project.id,
      node: {
        ...nodeSummary(project, node, true),
        images: node.images.map((image) => ({
          id: image.id,
          name: image.name,
          width: image.width,
          height: image.height,
        })),
      },
      connections,
    },
  };
}

function snapshotResult(payload: Record<string, unknown>) {
  const project = projectFor(payload.projectId);
  if (!project) {
    return { ok: false as const, errors: ['No Flow project is open.'] };
  }
  return {
    ok: true as const,
    result: { projectId: project.id, backup: buildBackup([project]) },
  };
}

/** Read only the saved bytes of distinct files, in bounded host requests. */
export async function readSourceHashes(projectId: string, files: string[]) {
  const api = getVsCodeApi();
  if (!api) throw new Error('Source checks require VS Code.');
  const paths = [...new Set(files)];
  const hashes = new Map<string, string>();
  for (let start = 0; start < paths.length; start += 100) {
    const batch = paths.slice(start, start + 100);
    const requestId = crypto.randomUUID();
    await new Promise<void>((resolve, reject) => {
      const unsubscribe = subscribeHostMessages((message) => {
        if (message.type !== 'flow:sourceHashesResult' || message.requestId !== requestId) return;
        clearTimeout(timer);
        unsubscribe();
        if (!Array.isArray(message.entries)) {
          reject(new Error(String(message.error || 'Source check failed.')));
          return;
        }
        for (const [path, hash] of message.entries) hashes.set(path, hash);
        resolve();
      });
      const timer = setTimeout(() => {
        unsubscribe();
        reject(new Error('Source check timed out. Try checking again.'));
      }, 30000);
      api.postMessage({ type: 'flow:sourceHashes', projectId, requestId, files: batch });
    });
  }
  return hashes;
}

async function captureCreatedBaselines(projectId: string, ids: Set<string>) {
  const state = useFlowStore.getState();
  if (state.workspaceProjectId !== projectId) return;
  const nodes = projectFor(projectId)?.nodes.filter(node =>
    ids.has(node.id) && node.provenance?.sourceFiles.length) ?? [];
  const hashes = await readSourceHashes(projectId, nodes.flatMap(node => node.provenance!.sourceFiles));
  for (const node of nodes) {
    const current = useFlowStore.getState();
    if (current.activeProjectId !== projectId || current.workspaceProjectId !== projectId) return;
    const latest = projectFor(projectId)?.nodes.find(candidate => candidate.id === node.id);
    if (latest?.provenance !== node.provenance || latest?.sourceBaseline) continue;
    const entries = node.provenance!.sourceFiles.map(file => [file, hashes.get(file)]);
    if (entries.every(([, hash]) => hash && /^[0-9a-f]{64}$/.test(hash))) {
      current.updateNode(node.id, { sourceBaseline: Object.fromEntries(entries) });
    }
  }
}

async function applyResult(payload: Record<string, unknown>) {
  const store = useFlowStore.getState();
  const result = store.applyExternalPlan({
    ops: payload.ops,
    dryRun: payload.dryRun === true,
    provenance: payload.provenance,
    projectId:
      typeof payload.projectId === 'string' ? payload.projectId : undefined,
  });

  let persisted = true;
  if (result.ok && !result.dryRun) {
    if (result.projectId && result.createdNodes.length) {
      // Baselines are optional. File I/O must not delay the atomic plan response.
      void captureCreatedBaselines(result.projectId, new Set(result.createdNodes.map(n => n.nodeId)))
        .catch(() => { /* The node remains explicitly unreviewed. */ });
    }
    await flushStorage();
    persisted = useFlowStore.getState().saveState === 'saved';
  }
  if (!persisted) {
    return {
      ok: false as const,
      errors: [
        ...result.errors,
        'The plan was applied in memory but could not be saved. Export a backup before closing Flow.',
      ],
      result: { ...result, persisted },
    };
  }
  return { ok: result.ok, errors: result.errors, result: { ...result, persisted } };
}

/**
 * The host only needs nodes reachable from a file. Sending the full Markdown
 * lets Quick Access generate Claude Code prompts while the webview is closed.
 */
function quickAccessPayload(project: Project) {
  return {
    type: 'flow:quickAccessIndex',
    version: 1,
    projectId: project.id,
    projectName: project.name,
    updatedAt: project.updatedAt,
    nodes: project.nodes
      .filter((node) => (node.provenance?.sourceFiles?.length ?? 0) > 0)
      .map((node) => ({
        id: node.id,
        title: node.title,
        description: node.description,
        markdown: node.markdown,
        details: node.details,
        sourceFiles: node.provenance?.sourceFiles ?? [],
      })),
  };
}

export function initCommandBridge(): void {
  const api = getVsCodeApi();
  if (!api) return;

  observeDocumentHistory((id, project, seed) => {
    const backup = project ? { ...buildBackup([project]), exportedAt: project.updatedAt } : null;
    api.postMessage({ type: 'flow:documentHistory', id, backup, seed });
  });

  let commandsReadyPosted = false;
  let lastWorkspaceProjectId: string | null = null;
  let quickAccessTimer: number | null = null;
  let lastQuickAccessSignature = '';

  const syncQuickAccess = () => {
    const state = useFlowStore.getState();
    if (state.status !== 'ready') return;
    const project = state.workspaceProjectId
      ? (state.projects.find(
          (candidate) => candidate.id === state.workspaceProjectId,
        ) ?? null)
      : null;
    if (!project) {
      if (lastQuickAccessSignature === 'empty') return;
      lastQuickAccessSignature = 'empty';
      api.postMessage({
        type: 'flow:quickAccessIndex',
        version: 1,
        projectId: '',
        nodes: [],
      });
      return;
    }
    const signature = `${project.id}:${project.updatedAt}`;
    if (signature === lastQuickAccessSignature) return;
    lastQuickAccessSignature = signature;
    api.postMessage(quickAccessPayload(project));
  };

  const scheduleQuickAccess = () => {
    if (quickAccessTimer !== null) window.clearTimeout(quickAccessTimer);
    quickAccessTimer = window.setTimeout(() => {
      quickAccessTimer = null;
      syncQuickAccess();
    }, 500);
  };

  const announce = () => {
    const state = useFlowStore.getState();
    if (state.status !== 'ready') return;
    // Report the link before signalling readiness so a queued apply uses the
    // project this app actually created or opened.
    if (
      state.workspaceProjectId &&
      state.workspaceProjectId !== lastWorkspaceProjectId
    ) {
      lastWorkspaceProjectId = state.workspaceProjectId;
      api.postMessage({
        type: 'flow:workspaceProject',
        projectId: state.workspaceProjectId,
        workspaceName: null,
      });
    }
    if (!commandsReadyPosted) {
      commandsReadyPosted = true;
      api.postMessage({ type: 'flow:commandsReady' });
    }
    // Keep the host's Quick Access index current without sending on every
    // keystroke; the debounce lands shortly after editing pauses.
    scheduleQuickAccess();
  };

  announce();
  useFlowStore.subscribe(announce);
  window.addEventListener('beforeunload', () => {
    if (quickAccessTimer !== null) {
      window.clearTimeout(quickAccessTimer);
      quickAccessTimer = null;
    }
    syncQuickAccess();
  });

  subscribeHostMessages((data) => {
    if (data.type === 'flow:workspaceLinked') {
      const projectId =
        typeof data.projectId === 'string' ? data.projectId : '';
      if (!projectId) return;
      const current = useFlowStore.getState();
      if (!current.projects.some((project) => project.id === projectId)) return;
      useFlowStore.setState({ workspaceProjectId: projectId });
      return;
    }
    if (data.type !== 'flow:command') return;
    const requestId = typeof data.requestId === 'string' ? data.requestId : '';
    if (!requestId) return;
    const command = typeof data.command === 'string' ? data.command : '';
    const payload = isRecord(data.payload) ? data.payload : {};

    void (async () => {
      let response: { ok: boolean; result?: unknown; errors?: string[] };
      try {
        switch (command) {
          case 'prepareClean': {
            document.body.inert = true;
            await flushStorage();
            const saved = await readProjectsForCleanup();
            const state = useFlowStore.getState();
            if (state.saveState === 'error' || !state.persistent) {
              throw new Error('Flow could not confirm that all edits are saved. Export your projects before cleaning.');
            }
            response = { ok: true, result: payload.backup ? buildBackup(saved) : {} };
            break;
          }
          case 'cancelClean':
            document.body.inert = false;
            response = { ok: true };
            break;
          case 'clearDatabase':
            await deleteFlowDatabase();
            try {
              for (const key of ['flow-theme', 'flow-view', 'flow-guide-completed', 'flow-ai-settings']) {
                window.localStorage.removeItem(key);
              }
            } catch { /* Webview localStorage may be unavailable. */ }
            response = { ok: true };
            break;
          case 'status':
            response = { ok: true, result: statusResult() };
            break;
          case 'list':
            response = listResult(payload);
            break;
          case 'get':
            response = getResult(payload);
            break;
          case 'snapshot':
            response = snapshotResult(payload);
            break;
          case 'apply':
            response = await applyResult(payload);
            break;
          case 'openNode': {
            const projectId =
              typeof payload.projectId === 'string' ? payload.projectId : '';
            const nodeId =
              typeof payload.nodeId === 'string' ? payload.nodeId : '';
            const state = useFlowStore.getState();
            const project = state.projects.find(
              (candidate) => candidate.id === projectId,
            );
            if (!project) {
              response = {
                ok: false,
                errors: [
                  'The Flow project linked to this workspace is no longer available.',
                ],
              };
              break;
            }
            if (!project.nodes.some((node) => node.id === nodeId)) {
              response = {
                ok: false,
                errors: ['That Flow documentation node no longer exists.'],
              };
              break;
            }
            if (state.activeProjectId !== projectId) {
              state.selectProject(projectId);
            }
            useFlowStore.getState().openInCanvas(nodeId);
            response = { ok: true, result: { projectId, nodeId } };
            break;
          }
          default:
            response = {
              ok: false,
              errors: [`Unknown Flow command "${command}".`],
            };
        }
      } catch (error) {
        response = {
          ok: false,
          errors: [error instanceof Error ? error.message : 'Flow command failed.'],
        };
      }

      let result = response.result;
      try {
        // Snapshots exist to back up whatever the project holds, so they are
        // exempt from the normal response-size guard.
        if (
          command !== 'snapshot' && command !== 'prepareClean' &&
          result !== undefined &&
          JSON.stringify(result).length > MAX_RESULT_BYTES
        ) {
          result = { error: 'The response is too large. Request less data.' };
          response = { ok: false, errors: ['The response is too large.'] };
        }
      } catch {
        result = undefined;
      }

      api.postMessage({
        type: 'flow:commandResult',
        requestId,
        ok: response.ok,
        ...(result !== undefined ? { result } : {}),
        ...(response.errors ? { errors: response.errors } : {}),
      });
    })();
  });
}
