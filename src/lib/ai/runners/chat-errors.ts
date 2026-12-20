// The proxy + provider wrap upstream errors as `${code}: ${message}` (the
// legacy StreamEvent error shape has no separate code field). Pull the code
// back out so the UI can pick a friendly localized message. Mirrors the
// reader's parseEventCode verbatim.
export function parseEventCode(message: string): { code: string | null; clean: string } {
  const match = /^([a-z_][a-z0-9_]*):\s*(.+)$/i.exec(message);
  if (match && match[1] && match[2]) {
    return { code: match[1], clean: match[2] };
  }
  return { code: null, clean: message };
}

export function friendlyChatError(
  code: string,
  fallback: string,
  pick: (tr: string, en: string) => string,
  context?: {
    presetLabel?: string;
    modelId?: string;
    authKind?: "oauth" | "api-key";
    fellBackFromOAuth?: boolean;
    upstreamDetail?: string;
  },
): string {
  const tag = context?.presetLabel
    ? context.modelId
      ? ` (${context.presetLabel} · ${context.modelId})`
      : ` (${context.presetLabel})`
    : "";
  const detail =
    context?.upstreamDetail && context.upstreamDetail.trim().length > 0
      ? ` — ${context.upstreamDetail.trim()}`
      : "";
  switch (code) {
    case "rate_limited":
      return pick(
        `Sağlayıcı oran sınırına ulaştı${tag}${detail}. Birkaç dakika bekle ya da Ayarlar → Models'tan farklı bir model seç.`,
        `Provider rate limit reached${tag}${detail}. Wait a few minutes or pick a different model in Settings → Models.`,
      );
    case "unauthorized":
      if (context?.authKind === "oauth") {
        return pick(
          `Claude Code OAuth token reddedildi${tag}${detail}. Terminalde \`claude setup-token\` ile yenisini üret, sonra Ayarlar → API anahtarlarından güncelle. Eğer Anthropic "direct browser access" engellemesi söylüyorsa Anthropic konsolunda "Direct browser access" izinini aç.`,
          `Claude Code OAuth token was rejected${tag}${detail}. Generate a new one with \`claude setup-token\` in your terminal, then update Settings → API keys. If Anthropic says "direct browser access" is blocked, enable that toggle in your Anthropic console.`,
        );
      }
      if (context?.fellBackFromOAuth) {
        return pick(
          `OAuth tercih ettin ama Claude Code OAuth token yok — yedek olarak API anahtarı denendi, o da reddedildi${tag}${detail}. Ayarlar → API anahtarlarından OAuth token ekle ya da geçerli bir API key gir.`,
          `OAuth was preferred but no Claude Code OAuth token is set — fell back to the Anthropic API key, which was also rejected${tag}${detail}. Add an OAuth token or a valid API key in Settings → API keys.`,
        );
      }
      return pick(
        `API anahtarı reddedildi${tag}${detail}. Ayarlar → API anahtarlarından kontrol et.`,
        `API key was rejected${tag}${detail}. Check Settings → API keys.`,
      );
    case "missing_key":
      return pick(
        `API anahtarı yok${tag}. Ayarlar → API anahtarlarından ekle.`,
        `No API key configured${tag}. Add one in Settings → API keys.`,
      );
    case "network":
      return pick(
        `Ağ hatası${tag}. Bağlantını kontrol edip tekrar dene.`,
        `Network error${tag}. Check your connection and try again.`,
      );
    case "upstream_error":
      return pick(
        `Sağlayıcı geçici bir hata döndürdü${tag}. Tekrar dene.`,
        `Provider returned a transient error${tag}. Try again.`,
      );
    default:
      return fallback;
  }
}
