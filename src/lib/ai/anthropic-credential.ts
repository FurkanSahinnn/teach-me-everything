import { getApiKey } from "@/lib/db/api-keys-repo";
import { type Provider } from "@/lib/db/schema";
import { usePrefs } from "@/stores/prefs";
import { getPreset } from "@/lib/ai/providers/presets";
import { isLocalUrl } from "@/lib/ai/providers/local-bypass";
import type { ProviderId } from "@/lib/ai/providers/types";

export type AnthropicAuthKind = "oauth" | "api-key";

export type AnthropicCredential = {
  key: string;
  kind: AnthropicAuthKind;
};

/**
 * Resolved credential for any chat preset, normalised so the caller can pass
 * `apiKey` + (optionally) `authKind` straight into ChatRequest without
 * re-doing the Anthropic-vs-others branch at every call site. Non-Anthropic
 * presets always come back with `authKind: undefined`.
 */
export type ChatCredential = {
  apiKey: string;
  authKind?: AnthropicAuthKind;
};

/**
 * Resolve which Anthropic credential to use for a chat call, honouring the
 * user's `preferredAnthropicAuth` + `strictAnthropicAuth` settings:
 *
 *  - preferred=oauth, strict=false → try OAuth first, fall back to API key
 *  - preferred=oauth, strict=true  → OAuth only (fail if missing/invalid)
 *  - preferred=api-key, strict=false → try API key first, fall back to OAuth
 *  - preferred=api-key, strict=true  → API key only (fail if missing/invalid)
 *
 * Returns `null` when no credential is available under the resolved policy.
 */
export async function resolveAnthropicCredential(): Promise<AnthropicCredential | null> {
  const { preferredAnthropicAuth, strictAnthropicAuth } = usePrefs.getState();

  const order: AnthropicAuthKind[] =
    preferredAnthropicAuth === "oauth"
      ? ["oauth", "api-key"]
      : ["api-key", "oauth"];

  for (const kind of order) {
    const provider = kind === "oauth" ? "claude-code-oauth" : "anthropic";
    let key: string | null = null;
    try {
      key = await getApiKey(provider);
    } catch {
      key = null;
    }
    if (key) return { key, kind };
    if (strictAnthropicAuth) return null;
  }
  return null;
}

/**
 * Resolve the credential to use for any chat preset. For "anthropic" this
 * delegates to resolveAnthropicCredential() so OAuth ↔ API-key preference
 * + strict mode stay honoured. For every other preset this falls through
 * to a plain getApiKey() lookup keyed by the preset id. Keyless presets
 * (local runtimes, local custom endpoints, agent CLIs) resolve to an empty
 * key when none is stored, so callers need no keyless check of their own.
 *
 * Returns null when nothing usable is on file. Throws nothing — error
 * messaging is the caller's job (each call site has its own copy).
 */
export async function resolveChatCredentialForPreset(
  presetId: ProviderId,
): Promise<ChatCredential | null> {
  if (presetId === "anthropic") {
    const cred = await resolveAnthropicCredential();
    if (!cred) return null;
    return { apiKey: cred.key, authKind: cred.kind };
  }
  // A provider that authenticates outside TME has no key to look up: the local
  // agent CLI signs requests with the user's own subscription session. Without
  // this branch every stage runner fails with `no_credential` before the
  // provider is ever given a chance to spawn.
  if (getPreset(presetId)?.externalAuth) return { apiKey: "" };

  let key: string | null = null;
  try {
    key = await getApiKey(presetId as Provider);
  } catch {
    key = null;
  }
  if (key) return { apiKey: key };
  return resolvePresetEndpoint(presetId).keyless ? { apiKey: "" } : null;
}

/**
 * Base URL and keyless state for a preset or custom endpoint. Accepts both
 * `custom:<id>` and the bare `<id>` that prefs stores. Unknown ids resolve to
 * an empty URL that still demands a key.
 */
export function resolvePresetEndpoint(presetId: string): {
  baseUrl: string;
  keyless: boolean;
} {
  const preset = getPreset(presetId as ProviderId);
  let baseUrl = preset?.baseUrl;
  if (baseUrl === undefined) {
    const endpointId = presetId.replace(/^custom:/, "");
    // Read the state directly so partial store mocks in callers' tests work.
    baseUrl = usePrefs.getState().customEndpoints?.find((e) => e.id === endpointId)?.baseUrl ?? "";
  }
  return { baseUrl, keyless: presetIsKeyless(presetId as ProviderId, baseUrl) };
}

/**
 * True when TME does not have to supply an API key for this preset.
 *
 * Two unrelated reasons land here: a self-hosted endpoint on the user's own
 * machine accepts an empty bearer, and a provider like the local agent CLI
 * authenticates entirely outside the app against the user's own subscription.
 *
 * Call sites used to test `isLocalUrl(preset.baseUrl)` directly, which silently
 * excluded the second case — a process-based provider has no URL at all, so the
 * check returned false and the caller demanded a key that can never exist.
 */
export function presetIsKeyless(presetId: ProviderId, baseUrl: string): boolean {
  if (getPreset(presetId)?.externalAuth === true) return true;
  return isLocalUrl(baseUrl);
}
