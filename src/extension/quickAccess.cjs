'use strict';

/**
 * Pure helpers for VS Code Quick Access.
 *
 * The extension host owns the reverse file-to-node index and the Claude Code
 * prompt generator. Keeping both free of the `vscode` API makes them testable
 * with `node:test` and keeps the webview completely out of the lookup path.
 */

const QUICK_ACCESS_VERSION = 1;

const MAX_NODES = 5000;
const MAX_ID_LENGTH = 100;
const MAX_PROJECT_NAME_LENGTH = 200;
const MAX_TITLE_LENGTH = 300;
// Match the domain limits used by plan validation so the prompt carries the
// complete documentation rather than truncating valid Markdown.
const MAX_DESCRIPTION_LENGTH = 20000;
const MAX_MARKDOWN_LENGTH = 500000;
const MAX_DETAIL_LENGTH = 20000;
const MAX_SOURCE_FILES = 200;
const MAX_PATH_LENGTH = 500;

const DETAIL_KEYS = [
  'purpose',
  'inputs',
  'outputs',
  'preconditions',
  'behavior',
  'successResult',
  'failureResult',
  'notes',
];

const DETAIL_LABELS = {
  purpose: 'Purpose',
  inputs: 'Inputs',
  outputs: 'Outputs',
  preconditions: 'Preconditions',
  behavior: 'Main behavior',
  successResult: 'Success result',
  failureResult: 'Failure result',
  notes: 'Notes',
};

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clip(value, max) {
  if (typeof value !== 'string') return '';
  return value.length > max ? value.slice(0, max) : value;
}

/**
 * Normalizes a workspace-relative path to POSIX separators and rejects
 * absolute, URI-style, and parent-escaping paths. Returns null when unsafe.
 */
function normalizeRelativePath(value) {
  if (typeof value !== 'string') return null;
  let candidate = value.trim();
  if (!candidate || candidate.length > MAX_PATH_LENGTH) return null;
  if (/[\u0000-\u001f\u007f]/.test(candidate)) return null;

  candidate = candidate.replace(/\\/g, '/');
  // Absolute POSIX/Windows paths and URI schemes are never valid provenance.
  if (candidate.startsWith('/') || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) {
    return null;
  }

  const segments = [];
  for (const segment of candidate.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') return null;
    segments.push(segment);
  }
  return segments.length > 0 ? segments.join('/') : null;
}

/** macOS and Windows are treated as case-insensitive; Linux is not. */
function isCaseInsensitive(platform) {
  return platform === 'win32' || platform === 'darwin';
}

function fileKey(path, platform) {
  const normalized = normalizeRelativePath(path);
  if (!normalized) return null;
  return isCaseInsensitive(platform) ? normalized.toLowerCase() : normalized;
}

function readDetails(raw) {
  if (!isRecord(raw)) return {};
  const details = {};
  for (const key of DETAIL_KEYS) {
    const value = typeof raw[key] === 'string' ? raw[key].trim() : '';
    if (value) details[key] = clip(value, MAX_DETAIL_LENGTH);
  }
  return details;
}

/**
 * Validates an index payload from the webview (or from VS Code's workspace
 * state) and rebuilds the reverse file map. A missing/invalid project id clears
 * the index by returning null.
 */
function buildIndex(payload, options = {}) {
  if (!isRecord(payload) || payload.version !== QUICK_ACCESS_VERSION) return null;
  const projectId =
    typeof payload.projectId === 'string' ? payload.projectId.trim() : '';
  if (!projectId || projectId.length > MAX_ID_LENGTH) return null;
  if (/[\u0000-\u001f\u007f]/.test(projectId)) return null;

  const platform = typeof options.platform === 'string' ? options.platform : 'linux';
  const projectName = clip(
    typeof payload.projectName === 'string' ? payload.projectName.trim() : '',
    MAX_PROJECT_NAME_LENGTH,
  );
  const updatedAt =
    typeof payload.updatedAt === 'string' && !Number.isNaN(Date.parse(payload.updatedAt))
      ? payload.updatedAt
      : null;

  const rawNodes = Array.isArray(payload.nodes) ? payload.nodes.slice(0, MAX_NODES) : [];
  const nodes = [];
  const nodeIds = new Set();
  const files = {};

  for (const raw of rawNodes) {
    if (!isRecord(raw)) continue;
    const id = typeof raw.id === 'string' ? raw.id.trim() : '';
    if (!id || id.length > MAX_ID_LENGTH || nodeIds.has(id)) continue;
    if (/[\u0000-\u001f\u007f]/.test(id)) continue;

    // Quick Access only needs nodes that can be reached from a file.
    const sourceFiles = [];
    const seenFiles = new Set();
    const rawFiles = Array.isArray(raw.sourceFiles)
      ? raw.sourceFiles.slice(0, MAX_SOURCE_FILES)
      : [];
    for (const rawFile of rawFiles) {
      const normalized = normalizeRelativePath(rawFile);
      if (!normalized) continue;
      const key = fileKey(normalized, platform);
      if (!key || seenFiles.has(key)) continue;
      seenFiles.add(key);
      sourceFiles.push(normalized);
      if (!files[key]) files[key] = [];
      if (!files[key].includes(id)) files[key].push(id);
    }
    if (sourceFiles.length === 0) continue;

    nodeIds.add(id);
    nodes.push({
      id,
      title: clip(
        typeof raw.title === 'string' ? raw.title.trim() : '',
        MAX_TITLE_LENGTH,
      ),
      description: clip(
        typeof raw.description === 'string' ? raw.description.trim() : '',
        MAX_DESCRIPTION_LENGTH,
      ),
      markdown: clip(
        typeof raw.markdown === 'string' ? raw.markdown : '',
        MAX_MARKDOWN_LENGTH,
      ),
      details: readDetails(raw.details),
      sourceFiles,
    });
  }

  return {
    version: QUICK_ACCESS_VERSION,
    projectId,
    projectName,
    updatedAt,
    nodes,
    files,
  };
}

/** Re-validates an index loaded from workspace state. */
function normalizeIndex(raw, options = {}) {
  return buildIndex(raw, options);
}

function buildNodeMap(index) {
  const map = new Map();
  if (!index || !Array.isArray(index.nodes)) return map;
  for (const node of index.nodes) {
    if (node && typeof node.id === 'string') map.set(node.id, node);
  }
  return map;
}

/**
 * Returns the nodes whose provenance references `file`. Pass a prebuilt
 * node map to keep tab switches O(1) on the node lookup.
 */
function findNodesForFile(index, file, platform, nodeMap) {
  if (!index || !isRecord(index.files)) return [];
  const key = fileKey(file, platform);
  if (!key) return [];
  const ids = index.files[key];
  if (!Array.isArray(ids) || ids.length === 0) return [];
  const lookup = nodeMap instanceof Map ? nodeMap : buildNodeMap(index);
  const matches = [];
  for (const id of ids) {
    const node = lookup.get(id);
    if (node) matches.push(node);
  }
  return matches;
}

function detailLines(details) {
  if (!isRecord(details)) return [];
  const lines = [];
  for (const key of DETAIL_KEYS) {
    const value = typeof details[key] === 'string' ? details[key].trim() : '';
    if (!value) continue;
    lines.push(`${DETAIL_LABELS[key]}: ${value}`);
  }
  return lines;
}

/**
 * Builds the self-contained prompt copied to the clipboard. Throws when the
 * node has no documentation text at all so the caller never copies an empty
 * prompt.
 */
function generateClaudePrompt({ projectName, node, activeFile }) {
  if (!isRecord(node)) throw new Error('The Flow node is unavailable.');
  const title = typeof node.title === 'string' ? node.title.trim() : '';
  if (!title) throw new Error('The Flow node has no title.');

  const currentFile = normalizeRelativePath(activeFile);
  if (!currentFile) throw new Error('The active file is outside the workspace.');

  const markdown = typeof node.markdown === 'string' ? node.markdown.trim() : '';
  const description =
    typeof node.description === 'string' ? node.description.trim() : '';
  const structured = detailLines(node.details);

  if (!markdown && !description && structured.length === 0) {
    throw new Error('This Flow node has no documentation text yet.');
  }

  const relatedFiles = Array.isArray(node.sourceFiles)
    ? node.sourceFiles
        .map((file) => normalizeRelativePath(file))
        .filter((file) => typeof file === 'string')
    : [];

  const sections = [
    'I am working on a codebase that has architecture and\n' +
      'feature documentation maintained in Flow.',
    'I want you to explain the following feature in detail.',
  ];

  const project = typeof projectName === 'string' ? projectName.trim() : '';
  if (project) sections.push(`PROJECT:\n${project}`);

  sections.push(`FEATURE:\n${title}`);
  sections.push(
    `FLOW DOCUMENTATION:\n${
      markdown || '(No Markdown documentation is recorded for this node yet.)'
    }`,
  );

  const notes = [];
  if (description) notes.push(`Summary:\n${description}`);
  if (structured.length > 0) notes.push(`Structured notes:\n${structured.join('\n')}`);
  if (notes.length > 0) sections.push(`ADDITIONAL NODE NOTES:\n${notes.join('\n\n')}`);

  sections.push(
    `RELATED SOURCE FILES:\n${
      relatedFiles.length > 0
        ? relatedFiles.map((file) => `- ${file}`).join('\n')
        : '- (none recorded)'
    }`,
  );
  sections.push(`CURRENTLY OPEN FILE:\n${currentFile}`);
  sections.push(
    [
      'YOUR TASK:',
      '',
      'Use the Flow documentation as the starting point.',
      '',
      'Inspect the actual source code in the repository and',
      'trace the complete implementation of this feature.',
      '',
      'Explain:',
      '',
      '1. What this feature does and why it exists.',
      '2. The complete execution flow, step by step.',
      '3. How the related files interact with each other.',
      '4. Important functions, classes, hooks, and components.',
      '5. API calls and backend interactions.',
      '6. Data flow and state management.',
      '7. Database interactions, if applicable.',
      '8. Authentication, authorization, and security logic.',
      '9. Error handling and edge cases.',
      '10. Dependencies on other modules or features.',
      '',
      'IMPORTANT REQUIREMENTS:',
      '',
      '- Do not rely only on the documentation.',
      '- Verify the documentation against the actual implementation.',
      '- Follow function calls and imports to understand the',
      '  complete execution flow.',
      '- Reference actual file paths and function names.',
      '- Clearly distinguish documented behaviour from',
      '  implementation behaviour.',
      '- Highlight missing, outdated, or contradictory documentation.',
      '- Do not modify any source files.',
      '- Do not make code changes.',
      '',
      'Finally, provide a clear explanation that a developer',
      'who is new to this feature can understand.',
    ].join('\n'),
  );

  return `${sections.join('\n\n')}\n`;
}

module.exports = {
  QUICK_ACCESS_VERSION,
  normalizeRelativePath,
  fileKey,
  isCaseInsensitive,
  buildIndex,
  normalizeIndex,
  buildNodeMap,
  findNodesForFile,
  generateClaudePrompt,
};
