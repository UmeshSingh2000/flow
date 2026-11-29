/**
 * TokenHarbor client for node summaries and chat.
 *
 * TokenHarbor exposes an OpenAI-compatible API, so the official `openai` SDK is
 * used with its base URL pointed at TokenHarbor. This module is the only place
 * that performs AI network calls, and it runs only when the user asks for a
 * summary or sends a chat message.
 */

import OpenAI from 'openai';
import { buildNodeContext } from '../core/aiContext';
import type { AiSettings } from '../core/aiSettings';
import { AiUsageError, usageFromResponse, type AiUsageSnapshot } from '../core/aiUsage';
import type { Project } from '../core/types';

export const TOKEN_HARBOR_BASE_URL = 'https://tokenharbor.ai/v1';
export const TOKEN_HARBOR_USAGE_URL = 'https://tokenharbor.ai/api/cli/free-tier';

export type ChatRole = 'user' | 'assistant';

export interface ChatTurn {
  role: ChatRole;
  content: string;
}

const SYSTEM_PROMPT = [
  'You help a developer understand one node of their software project map.',
  'The node context below comes from the user\'s own documentation. Answer from it,',
  'say clearly when the context does not contain the answer, and keep answers concise.',
].join(' ');

const SUMMARY_INSTRUCTION =
  'Summarize this node in a few short bullet points: its purpose, how it behaves, and its key dependencies. Do not invent details that are not in the context.';

export class AiConfigurationError extends Error {}

function createClient(apiKey: string): OpenAI {
  if (!apiKey) {
    throw new AiConfigurationError('Add your TokenHarbor API key in Settings first.');
  }
  return new OpenAI({
    apiKey,
    baseURL: TOKEN_HARBOR_BASE_URL,
    // The key is supplied by the user and used only from this device.
    dangerouslyAllowBrowser: true,
  });
}

export function describeAiError(error: unknown): string {
  if (error instanceof AiConfigurationError) return error.message;
  if (error instanceof OpenAI.AuthenticationError) {
    return 'TokenHarbor rejected the API key. Check it in Settings.';
  }
  if (error instanceof OpenAI.RateLimitError) {
    return 'TokenHarbor rate limit reached. Try again shortly.';
  }
  if (error instanceof OpenAI.APIConnectionError) {
    return 'Could not reach TokenHarbor. Check your internet connection.';
  }
  if (error instanceof OpenAI.APIError) {
    // Surface the API's own message (for example an unavailable model), but
    // keep it short enough for the panel.
    const detail = typeof error.message === 'string' ? error.message.trim() : '';
    if (detail && detail.length <= 400) return `TokenHarbor: ${detail}`;
    return `TokenHarbor request failed${error.status ? ` (${error.status})` : ''}.`;
  }
  return error instanceof Error ? error.message : 'The AI request failed.';
}

/**
 * Reads the account's remaining TokenHarbor allowance. Read-only and free; the
 * account is identified by the saved API key.
 *
 * The TokenHarbor CLI endpoint does not currently send CORS headers, so this
 * direct request works only where the browser's CORS policy allows it. The VS
 * Code webview routes through the extension host instead (see `loadUsage` in
 * `vscodeBridge.ts`).
 */
export async function fetchTokenHarborUsage(
  apiKey: string,
  signal?: AbortSignal,
): Promise<AiUsageSnapshot> {
  if (!apiKey) {
    throw new AiConfigurationError('Add your TokenHarbor API key in Settings first.');
  }

  let response: Response;
  try {
    response = await fetch(TOKEN_HARBOR_USAGE_URL, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new AiUsageError(
      'Could not reach TokenHarbor. The web app may be blocked by browser CORS; the VS Code extension can load usage.',
    );
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // The status mapping below reports a clearer error for non-2xx responses.
  }
  return usageFromResponse(response.status, body);
}

interface RunOptions {
  settings: AiSettings;
  signal?: AbortSignal;
  /** Called with each text fragment as it streams in. */
  onDelta: (fragment: string) => void;
}

/**
 * Streams a chat completion. Resolves with the full reply text.
 * `messages` must already contain the system context and prior turns.
 */
async function streamCompletion(
  messages: Array<{ role: 'system' | ChatRole; content: string }>,
  { settings, signal, onDelta }: RunOptions,
): Promise<string> {
  const client = createClient(settings.apiKey);
  const stream = await client.chat.completions.create(
    { model: settings.model, messages, stream: true },
    { signal },
  );
  let full = '';
  for await (const chunk of stream) {
    const fragment = chunk.choices[0]?.delta?.content ?? '';
    if (!fragment) continue;
    full += fragment;
    onDelta(fragment);
  }
  return full;
}

export function summarizeNode(
  project: Project,
  nodeId: string,
  options: RunOptions,
): Promise<string> {
  const context = buildNodeContext(project, nodeId);
  return streamCompletion(
    [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: `${SUMMARY_INSTRUCTION}\n\nNode context:\n${context}` },
    ],
    options,
  );
}

/**
 * Chat about a node. The node context is sent with every turn so answers stay
 * grounded in the current documentation even if the user edited it meanwhile.
 */
export function chatAboutNode(
  project: Project,
  nodeId: string,
  history: ChatTurn[],
  options: RunOptions,
): Promise<string> {
  const context = buildNodeContext(project, nodeId);
  return streamCompletion(
    [
      { role: 'system', content: `${SYSTEM_PROMPT}\n\nNode context:\n${context}` },
      ...history.map((turn) => ({ role: turn.role, content: turn.content })),
    ],
    options,
  );
}
