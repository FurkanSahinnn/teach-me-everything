// Preset for a user-defined endpoint. Kept apart from the registry so the
// Settings pickers can list endpoints without importing every adapter.

import type { CustomEndpoint } from "@/stores/prefs";
import { isLocalUrl } from "./local-bypass";
import type { ProviderPreset } from "./types";

export function customPreset(ep: CustomEndpoint): ProviderPreset {
  return {
    id: `custom:${ep.id}`,
    label: ep.label,
    family: ep.family,
    kind: "chat",
    baseUrl: ep.baseUrl,
    // Bearer is what self-hosted OpenAI-compatible gateways accept; Gemini
    // endpoints expect Google's header. An empty key is omitted by the adapter.
    auth:
      ep.family === "gemini"
        ? { kind: "header", headerName: "x-goog-api-key" }
        : { kind: "bearer" },
    capabilities: {
      cacheControl: false,
      // We cannot probe the model, so JSON-via-prompt is the safe fallback.
      toolUse: "json",
      streaming: true,
      vision: false,
    },
    defaultModels: { chat: "local-model" },
    freeTier: isLocalUrl(ep.baseUrl),
    docsUrl: "",
  };
}
