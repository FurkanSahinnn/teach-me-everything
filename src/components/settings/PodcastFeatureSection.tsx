"use client";

// Phase 11.C — Master toggle for the podcast / audio feature surface.
//
// Flipping this off hides the audio entries in the sidebar and gates the
// `GenerateScriptModal`. Users who don't want any TTS at all can erase the
// feature from their workspace without having to ignore the entry point.

import { SettingsGroup, SettingsRow } from "@/components/settings/layout/SettingsPrimitives";
import { Switch } from "@/components/ui/Switch";
import { useLocalePick } from "@/i18n/IntlProvider";
import { usePrefs } from "@/stores/prefs";

export function PodcastFeatureSection(): React.ReactElement {
  const pick = useLocalePick();
  const enabled = usePrefs((s) => s.podcastFeatureEnabled);
  const setEnabled = usePrefs((s) => s.setPodcastFeatureEnabled);
  return (
    <SettingsGroup>
      <SettingsRow
        title={pick("Ses özeti üretimi", "Create audio overviews")}
        htmlFor="podcast-enabled"
        description={
          <>
            {pick(
              "Kapattığında menüdeki Ses Özeti bağlantısı ve oluşturma düğmeleri gizlenir. Kayıtlı bölümler korunur.",
              "Turning this off hides the sidebar link and creation buttons. Saved episodes are kept.",
            )}
          </>
        }
        control={
          <Switch
            id="podcast-enabled"
            checked={enabled}
            onCheckedChange={(next) => setEnabled(next)}
            ariaLabel={pick("Ses özeti üretimi", "Create audio overviews")}
          />
        }
      />
    </SettingsGroup>
  );
}
