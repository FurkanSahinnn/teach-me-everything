// Why a slide deck or e-book could not be read. The code is what gets stored on
// the source row, so the text follows the interface language, not the language
// that was active during the upload.

const TEXTS = {
  document_too_large: {
    tr: "Dosya açıldığında çok fazla yer kaplıyor. Daha küçük parçalara bölüp yeniden dene.",
    en: "The file takes up too much space once unpacked. Split it into smaller files and try again.",
  },
  document_broken: {
    tr: "Dosya açılamadı. Bozuk olabilir ya da uzantısı içeriğiyle uyuşmuyor. Yeniden indirip dene.",
    en: "The file could not be opened. It may be damaged, or its extension does not match its content. Download it again and retry.",
  },
  document_password: {
    tr: "Dosya parolayla korunuyor. Parolayı kaldırıp yeniden yükle.",
    en: "The file is protected with a password. Remove the password and upload it again.",
  },
  document_drm: {
    tr: "Bu e-kitap kopya korumalı (DRM), bu yüzden metni okunamıyor. Korumasız bir EPUB dosyası ekle.",
    en: "This e-book is copy protected (DRM), so its text cannot be read. Add an EPUB file without protection.",
  },
  document_legacy_ppt: {
    tr: "Eski .ppt sunuları okunamıyor. Sunuyu PowerPoint veya LibreOffice ile açıp .pptx olarak kaydet, sonra yeniden ekle.",
    en: "Old .ppt presentations cannot be read. Open it in PowerPoint or LibreOffice, save it as .pptx and add it again.",
  },
  document_no_text: {
    tr: "Dosyada okunabilir metin yok. Yalnızca görsellerden oluşuyor olabilir; görseller içe aktarılmıyor.",
    en: "The file has no readable text. It may contain only images, which are not imported.",
  },
} as const;

export type DocumentErrorCode = keyof typeof TEXTS;

export class DocumentError extends Error {
  constructor(readonly code: DocumentErrorCode) {
    super(code);
    this.name = "DocumentError";
  }
}

/** Readable text for a stored ingest error; other messages pass through unchanged. */
export function ingestErrorText(message: string, pick: (tr: string, en: string) => string): string {
  if (!Object.hasOwn(TEXTS, message)) return message;
  const text = TEXTS[message as DocumentErrorCode];
  return pick(text.tr, text.en);
}
