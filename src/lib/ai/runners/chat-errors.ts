import { redactSecrets } from "@/lib/utils/redact-secrets";

// The proxy + provider wrap upstream errors as `${code}: ${message}` (the
// legacy StreamEvent error shape has no separate code field). Pull the code
// back out so the UI can pick a friendly localized message.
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
    /** A failed retry drops the partial answer and keeps the one before it. */
    keptPrevious?: boolean;
  },
): string {
  const tag = context?.presetLabel
    ? context.modelId
      ? ` (${context.presetLabel} · ${context.modelId})`
      : ` (${context.presetLabel})`
    : "";
  const detail =
    context?.upstreamDetail && context.upstreamDetail.trim().length > 0
      ? ` — ${redactSecrets(context.upstreamDetail.trim())}`
      : "";
  switch (code) {
    case "rate_limited":
      return pick(
        `Sağlayıcı oran sınırına ulaştı${tag}${detail}. Birkaç dakika bekle ya da Ayarlar → Modeller'den farklı bir model seç.`,
        `Provider rate limit reached${tag}${detail}. Wait a few minutes or pick a different model in Settings → Models.`,
      );
    case "unauthorized":
      if (context?.authKind === "oauth") {
        return pick(
          `Claude Code OAuth token reddedildi${tag}${detail}. Terminalde \`claude setup-token\` ile yenisini üret, sonra Ayarlar → Sağlayıcılar'dan güncelle. Eğer Anthropic "direct browser access" engellemesi söylüyorsa Anthropic konsolunda "Direct browser access" izinini aç.`,
          `Claude Code OAuth token was rejected${tag}${detail}. Generate a new one with \`claude setup-token\` in your terminal, then update Settings → Providers. If Anthropic says "direct browser access" is blocked, enable that toggle in your Anthropic console.`,
        );
      }
      if (context?.fellBackFromOAuth) {
        return pick(
          `OAuth tercih ettin ama Claude Code OAuth token yok — yedek olarak API anahtarı denendi, o da reddedildi${tag}${detail}. Ayarlar → Sağlayıcılar'dan OAuth token ekle ya da geçerli bir API key gir.`,
          `OAuth was preferred but no Claude Code OAuth token is set — fell back to the Anthropic API key, which was also rejected${tag}${detail}. Add an OAuth token or a valid API key in Settings → Providers.`,
        );
      }
      return pick(
        `API anahtarı reddedildi${tag}${detail}. Ayarlar → Sağlayıcılar'dan kontrol et.`,
        `API key was rejected${tag}${detail}. Check Settings → Providers.`,
      );
    case "missing_key":
      return pick(
        `API anahtarı yok${tag}. Ayarlar → Sağlayıcılar'dan ekle.`,
        `No API key configured${tag}. Add one in Settings → Providers.`,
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
    case "overloaded":
      return pick(
        `Sağlayıcı şu an aşırı yüklü${tag}. Biraz bekleyip tekrar dene.`,
        `The provider is overloaded right now${tag}. Wait a moment and try again.`,
      );
    case "forbidden":
      return pick(
        `Bu anahtarın bu isteğe izni yok${tag}${detail}. Sağlayıcı hesabındaki izinleri kontrol et.`,
        `This key is not permitted to make this request${tag}${detail}. Check the permissions on your provider account.`,
      );
    case "billing":
      return pick(
        `Sağlayıcı hesabında faturalama sorunu var${tag}${detail}. Bakiyeni ve ödeme bilgilerini kontrol et.`,
        `There is a billing problem on your provider account${tag}${detail}. Check your credit and payment details.`,
      );
    case "not_found":
      return pick(
        `Model bulunamadı${tag}. Ayarlar → Modeller'den başka bir model seç.`,
        `Model not found${tag}. Pick another model in Settings → Models.`,
      );
    case "request_too_large":
      return pick(
        `İstek çok büyük${tag}. Bağlamı küçültüp tekrar dene.`,
        `The request is too large${tag}. Reduce the context and try again.`,
      );
    case "incomplete_stream":
      if (context?.keptPrevious) {
        return pick(
          `Yanıt tamamlanmadan bağlantı kesildi${tag}. Önceki yanıt korundu; tekrar dene.`,
          `The response was cut off before it finished${tag}. Your previous answer is kept; try again.`,
        );
      }
      return pick(
        `Yanıt tamamlanmadan bağlantı kesildi${tag}. Alınan kısım korundu; tekrar dene.`,
        `The response was cut off before it finished${tag}. What arrived is kept; try again.`,
      );
    default:
      return redactSecrets(fallback);
  }
}
