/**
 * Parsing for TokenHarbor's usage/allowance response (`GET /api/cli/free-tier`).
 *
 * Kept platform-independent so the same validation can run in the web app, the
 * VS Code webview, and tests. Network access lives in `src/ai/tokenHarbor.ts`.
 */

export interface AiUsageSnapshot {
  onPlan: boolean;
  planName: string | null;
  /** Null when the account's response does not report a plan allowance. */
  planUsedPercent: number | null;
  planExhausted: boolean;
  /** Free-tier allowance usage. */
  usedPercent: number;
  exhausted: boolean;
  /** Null when the API does not report activation state. */
  activated: boolean | null;
  resetAt: string | null;
  models: string[];
  modelsEnabled: boolean;
}

export interface AiUsageMeter {
  id: 'plan' | 'free';
  label: string;
  usedPercent: number;
  remainingPercent: number;
  exhausted: boolean;
}

export class AiUsageError extends Error {}

/**
 * Maps an allowance HTTP response to a usage snapshot or a user-facing error.
 * Shared by the direct browser request and the VS Code extension-host bridge.
 */
export function usageFromResponse(status: number, body: unknown): AiUsageSnapshot {
  if (status === 401) {
    throw new AiUsageError('TokenHarbor rejected the API key. Check it in Settings.');
  }
  if (status === 403) {
    throw new AiUsageError('TokenHarbor needs your email verified before it can show usage.');
  }
  if (status === 500) {
    throw new AiUsageError('TokenHarbor could not look up usage right now. Try again shortly.');
  }
  if (status < 200 || status >= 300) {
    throw new AiUsageError(`Could not load TokenHarbor usage (${status}).`);
  }
  return parseAiUsage(body);
}

function isPercent(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100;
}

function optionalPercent(value: unknown): number | null {
  return isPercent(value) ? value : null;
}

function optionalString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function optionalIsoDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  return Number.isNaN(Date.parse(value)) ? null : value;
}

/**
 * Validates the untrusted JSON body. Throws `AiUsageError` when the required
 * free-tier fields are missing or malformed, so the UI never shows a fabricated
 * percentage.
 */
export function parseAiUsage(raw: unknown): AiUsageSnapshot {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new AiUsageError('TokenHarbor returned an unexpected usage response.');
  }
  const body = raw as Record<string, unknown>;
  if (!isPercent(body.used_pct) || typeof body.exhausted !== 'boolean') {
    throw new AiUsageError('TokenHarbor returned an unexpected usage response.');
  }

  const models = Array.isArray(body.models)
    ? body.models.filter((model): model is string => typeof model === 'string' && model !== '')
    : [];

  return {
    onPlan: body.on_plan === true,
    planName: optionalString(body.plan_name),
    planUsedPercent: optionalPercent(body.plan_used_pct),
    planExhausted: body.plan_exhausted === true,
    usedPercent: body.used_pct,
    exhausted: body.exhausted,
    activated: typeof body.activated === 'boolean' ? body.activated : null,
    resetAt: optionalIsoDate(body.reset_at),
    models,
    modelsEnabled: body.models_enabled !== false,
  };
}

function meter(
  id: AiUsageMeter['id'],
  label: string,
  usedPercent: number,
  exhausted: boolean,
): AiUsageMeter {
  return {
    id,
    label,
    usedPercent,
    // An exhausted allowance has no remaining capacity even if the reported
    // percentage has not reached 100 yet.
    remainingPercent: exhausted ? 0 : Math.max(0, 100 - usedPercent),
    exhausted,
  };
}

/**
 * The meters to display in Settings. A plan (when present) comes first because
 * it is the allowance the account is currently spending; the free allowance is
 * shown underneath.
 */
export function aiUsageMeters(usage: AiUsageSnapshot): AiUsageMeter[] {
  const meters: AiUsageMeter[] = [];
  if (usage.onPlan && usage.planUsedPercent !== null) {
    meters.push(
      meter(
        'plan',
        usage.planName ?? 'Plan',
        usage.planUsedPercent,
        usage.planExhausted,
      ),
    );
  }
  meters.push(meter('free', 'Free allowance', usage.usedPercent, usage.exhausted));
  return meters;
}
