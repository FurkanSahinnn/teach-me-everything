import { SynthesizePodcastError, type SynthesizePodcastErrorCode } from "@/lib/podcast/synthesize";

const MESSAGES: Record<SynthesizePodcastErrorCode, [tr: string, en: string]> = {
  not_found: ["Podcast bulunamadı.", "Podcast not found."],
  no_segments: ["Seslendirilecek metin yok.", "There is no script to voice."],
  missing_voice: ["Bir konuşmacı için ses seçilmemiş.", "A speaker has no voice assigned."],
  adapter_not_ready: ["Ses motoru hazır değil. Ayarlar → Ses bölümünü kontrol et.", "The voice engine is not ready. Check Settings → Audio."],
  tts_error: ["Seslendirme başarısız oldu.", "Speech synthesis failed."],
  decode_error: ["Üretilen ses çözülemedi.", "The generated audio could not be decoded."],
  aborted: ["Seslendirme iptal edildi.", "Synthesis was cancelled."],
  persist_error: ["Ses kaydedilemedi. Disk alanını kontrol et.", "The audio could not be saved. Check free disk space."],
};

// The lib's messages are English diagnostics; the code carries the meaning and
// the raw text is kept only where it names the actual cause.
export function describeSynthesisError(
  err: unknown,
  pick: (tr: string, en: string) => string,
): string {
  if (!(err instanceof SynthesizePodcastError)) return err instanceof Error ? err.message : String(err);
  const message = pick(...MESSAGES[err.code]);
  return ["adapter_not_ready", "tts_error", "decode_error", "persist_error"].includes(err.code)
    ? `${message} (${err.message})`
    : message;
}
