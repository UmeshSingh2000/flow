/**
 * Device-level AI settings (TokenHarbor API key and model).
 *
 * Stored only in this browser's local storage. The key is never written to a
 * project, a backup export, or a share snapshot, and it is never sent anywhere
 * except TokenHarbor when the user asks for a summary or chat.
 */

import { create } from 'zustand';
import {
  emptyAiSettings,
  normalizeAiSettings,
  parseStoredAiSettings,
  type AiSettings,
} from '../core/aiSettings';

const AI_SETTINGS_KEY = 'flow-ai-settings';

function readStored(): AiSettings {
  try {
    const raw = window.localStorage.getItem(AI_SETTINGS_KEY);
    return parseStoredAiSettings(raw ? JSON.parse(raw) : null);
  } catch {
    return emptyAiSettings();
  }
}

function writeStored(settings: AiSettings): boolean {
  try {
    window.localStorage.setItem(AI_SETTINGS_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}

export interface AiStore {
  settings: AiSettings;
  /** False when local storage refused the write, so the UI can say so. */
  saveError: string | null;
  save(input: { apiKey: string; model: string }): { ok: boolean; error?: string };
  clearKey(): void;
}

export const useAiStore = create<AiStore>()((set, get) => ({
  settings: readStored(),
  saveError: null,

  save(input) {
    const result = normalizeAiSettings(input);
    if (!result.ok) return { ok: false, error: result.error };
    if (!writeStored(result.value)) {
      const error = 'Could not save the AI settings on this device. Local storage is unavailable.';
      set({ saveError: error });
      return { ok: false, error };
    }
    set({ settings: result.value, saveError: null });
    return { ok: true };
  },

  clearKey() {
    const next = { ...get().settings, apiKey: '' };
    if (writeStored(next)) set({ settings: next, saveError: null });
  },
}));
