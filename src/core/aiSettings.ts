/**
 * Validation for the optional AI (TokenHarbor) settings.
 *
 * These settings are device-level preferences, not project data. They are never
 * part of a project, a backup export, or a share snapshot.
 */

import { DEFAULT_AI_MODEL_ID, isAvailableAiModel } from './aiModels';

export const DEFAULT_AI_MODEL = DEFAULT_AI_MODEL_ID;
const MAX_MODEL_LENGTH = 200;
const MIN_KEY_LENGTH = 8;

export interface AiSettings {
  apiKey: string;
  model: string;
}

export type AiSettingsResult =
  | { ok: true; value: AiSettings }
  | { ok: false; error: string };

export function emptyAiSettings(): AiSettings {
  return { apiKey: '', model: DEFAULT_AI_MODEL };
}

/** Trims and validates user input. An empty model falls back to the default. */
export function normalizeAiSettings(input: { apiKey: string; model: string }): AiSettingsResult {
  const apiKey = input.apiKey.trim();
  const model = input.model.trim() || DEFAULT_AI_MODEL;

  if (apiKey && (apiKey.length < MIN_KEY_LENGTH || /\s/.test(apiKey))) {
    return { ok: false, error: 'That does not look like a TokenHarbor API key.' };
  }
  if (model.length > MAX_MODEL_LENGTH || /\s/.test(model)) {
    return { ok: false, error: 'Choose one of the available models.' };
  }
  if (!isAvailableAiModel(model)) {
    return { ok: false, error: 'That model is not available to this key. Choose one from the list.' };
  }
  return { ok: true, value: { apiKey, model } };
}

/** Reads untrusted stored JSON. Anything malformed becomes the empty default. */
export function parseStoredAiSettings(raw: unknown): AiSettings {
  if (!raw || typeof raw !== 'object') return emptyAiSettings();
  const candidate = raw as Record<string, unknown>;
  const rawKey = typeof candidate.apiKey === 'string' ? candidate.apiKey : '';
  const rawModel = typeof candidate.model === 'string' ? candidate.model : '';
  // Older builds allowed any model id. Fall back to the default when the saved
  // value is no longer offered instead of making the user re-save settings.
  const model = isAvailableAiModel(rawModel) ? rawModel : DEFAULT_AI_MODEL_ID;
  const result = normalizeAiSettings({ apiKey: rawKey, model });
  return result.ok ? result.value : emptyAiSettings();
}
