/**
 * Test-only bundle entry. `npm test` compiles this to `.test-build/core.cjs`
 * with Rolldown so the pure TypeScript core can run under node:test without a
 * TypeScript loader (the project imports are extensionless).
 */
export * from '../../src/core/operations';
export { computeAutoLayout } from '../../src/core/layout';
export { parseSourceFence } from '../../src/core/sourceFence';
export {
  createConnection,
  createNodeRecord,
  createProject,
  deleteNode,
  duplicateNode,
  getNode,
  getRootNode,
  updateNode,
} from '../../src/core/graph';
export { buildNodeContext, nodeTitlePath, MAX_CONTEXT_CHARS } from '../../src/core/aiContext';
export {
  DEFAULT_AI_MODEL,
  normalizeAiSettings,
  parseStoredAiSettings,
} from '../../src/core/aiSettings';
export {
  AiUsageError,
  aiUsageMeters,
  parseAiUsage,
  usageFromResponse,
} from '../../src/core/aiUsage';
export {
  AVAILABLE_AI_MODELS,
  DEFAULT_AI_MODEL_ID,
  filterAiModels,
  findAiModel,
  isAvailableAiModel,
} from '../../src/core/aiModels';
export { fileStatus, reviewStatus } from '../../src/core/freshness';
export { buildBackup, validateBackup } from '../../src/core/validation';

export { matchNode } from '../../src/core/projectSearch';
export { buildTreeRows } from '../../src/ui/treeModel';
export { buildRows, searchRows } from '../../src/ui/views/rows';
