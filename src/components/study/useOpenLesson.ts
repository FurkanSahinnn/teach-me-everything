"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import { openLessonNote } from "@/lib/db/study";

/** Go to a lesson, writing its starting note the first time. */
export function useOpenLesson(workspaceId: string): {
  openingId: string | null;
  openLesson: (curriculumItemId: string) => Promise<void>;
} {
  const router = useRouter();
  const pick = useLocalePick();
  const { toast } = useToast();
  const [openingId, setOpeningId] = useState<string | null>(null);

  async function openLesson(curriculumItemId: string): Promise<void> {
    setOpeningId(curriculumItemId);
    try {
      const note = await openLessonNote(curriculumItemId, pick("tr", "en") as "tr" | "en");
      router.push(`/w/${workspaceId}/study/${note.id}`);
    } catch (error) {
      toast({
        variant: "error",
        title: pick("Ders açılamadı", "Could not open the lesson"),
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setOpeningId(null);
    }
  }

  return { openingId, openLesson };
}
