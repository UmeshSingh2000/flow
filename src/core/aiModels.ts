/**
 * Models the Flow AI assistant offers.
 *
 * This is a curated subset of TokenHarbor's catalog: the models this
 * application's token can use. `id` is the exact value sent in the API `model`
 * field; `label` is what the picker shows. Keep the two in sync when the
 * catalog changes.
 */

export type AiModelAccess = 'agent-pass' | 'free';

export interface AiModelOption {
  id: string;
  label: string;
  access: AiModelAccess;
}

/** Used when no valid model has been chosen yet. */
export const DEFAULT_AI_MODEL_ID = 'deepseek-v4.1-flash-1017';

export const AVAILABLE_AI_MODELS: readonly AiModelOption[] = [
  { id: 'gpt-6-luna', label: 'GPT-6 Luna', access: 'agent-pass' },
  { id: 'muse-ember', label: 'Muse Ember', access: 'agent-pass' },
  { id: 'glm-5.3-flash', label: 'GLM 5.3 Flash', access: 'agent-pass' },
  { id: 'claude-haiku-5.5', label: 'Claude Haiku 5.5', access: 'agent-pass' },
  {
    id: 'deepseek-v4.1-flash-1017',
    label: 'DeepSeek V4.1 Flash 1017',
    access: 'agent-pass',
  },
  {
    id: 'deepseek-v4.1-flash-1017-fast',
    label: 'DeepSeek V4.1 Flash 1017 Fast',
    access: 'agent-pass',
  },
  { id: 'qwen3.8-flash', label: 'Qwen 3.8 Flash', access: 'agent-pass' },
  { id: 'minimax-m3.1-flash', label: 'Minimax M3.1 Flash', access: 'agent-pass' },
  { id: 'mimo-v2.6-flash:free', label: 'MiMo V2.6 Flash', access: 'free' },
  { id: 'deepseek-v4.1-flash:free', label: 'DeepSeek V4.1 Flash', access: 'free' },
];

const byId = new Map(AVAILABLE_AI_MODELS.map((model) => [model.id, model]));

export function findAiModel(id: string): AiModelOption | undefined {
  return byId.get(id);
}

export function isAvailableAiModel(id: string): boolean {
  return byId.has(id);
}

/**
 * Filters the curated list by label or id. Prefix matches come before
 * substring matches so typing "deep" surfaces both DeepSeek models promptly.
 */
export function filterAiModels(query: string): AiModelOption[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return [...AVAILABLE_AI_MODELS];

  const prefix: AiModelOption[] = [];
  const contains: AiModelOption[] = [];
  for (const model of AVAILABLE_AI_MODELS) {
    const label = model.label.toLowerCase();
    const id = model.id.toLowerCase();
    if (label.startsWith(needle) || id.startsWith(needle)) prefix.push(model);
    else if (label.includes(needle) || id.includes(needle)) contains.push(model);
  }
  return [...prefix, ...contains];
}
