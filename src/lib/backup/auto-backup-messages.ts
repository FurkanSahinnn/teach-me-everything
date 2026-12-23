// The stored error is a code plus technical detail, so that it can be shown in
// whatever language the app is in when the user reads it.

import type { AutoBackupErrorCode } from "./auto-backup";

type Pick = (tr: string, en: string) => string;

const MESSAGES: Record<AutoBackupErrorCode, [tr: string, en: string]> = {
  "folder-missing": [
    "Yedek klasörü bulunamadı ya da açılamadı. Diskin bağlı olduğunu kontrol et veya başka bir klasör seç.",
    "The backup folder could not be found or opened. Check that the drive is connected, or choose another folder.",
  ],
  "inside-vault": [
    "Yedek klasörü, notlarının eşitlendiği klasörün içinde. Başka bir klasör seç.",
    "The backup folder is inside the folder your notes are synced to. Choose another one.",
  ],
  "export-failed": ["Verilerin okunamadığı için yedek alınamadı.", "Your data could not be read, so no backup was made."],
  "write-failed": [
    "Yedek dosyası yazılamadı. Diskte boş yer olduğunu kontrol et. Windows’ta klasör koruması (Denetimli klasör erişimi) açıksa uygulamaya izin ver ya da başka bir klasör seç.",
    "The backup file could not be written. Check that the disk has free space. If folder protection (Controlled folder access) is on in Windows, allow this app or choose another folder.",
  ],
  "verify-failed": [
    "Yazılan dosya kontrolden geçmedi, bu yüzden yedek sayılmadı.",
    "The written file did not pass the check, so it was not kept as a backup.",
  ],
  "empty-library": [
    "Hiç çalışma alanı yok, bu yüzden yeni yedek alınmadı. Eski yedeklerin olduğu gibi duruyor.",
    "There are no workspaces, so no new backup was made. Your older backups were all kept.",
  ],
  "prune-failed": [
    "Yeni yedek alındı ama eski bir yedek dosyası silinemedi.",
    "The new backup was made, but an old backup file could not be deleted.",
  ],
};

export function describeAutoBackupError(stored: string, pick: Pick): string {
  const split = stored.indexOf(": ");
  const code = split === -1 ? stored : stored.slice(0, split);
  const known = MESSAGES[code as AutoBackupErrorCode];
  if (!known) return stored;
  const detail = split === -1 ? "" : ` (${stored.slice(split + 2)})`;
  return `${pick(...known)}${detail}`;
}
