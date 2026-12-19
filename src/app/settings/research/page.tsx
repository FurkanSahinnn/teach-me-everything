"use client";

import { useTranslations } from "next-intl";
import { useLocalePick } from "@/i18n/IntlProvider";
import { SettingsGroup, SettingsPage, SettingsSection } from "@/components/settings/layout/SettingsPrimitives";
import { ApiKeyRow, VaultBanner } from "@/components/settings/ApiKeyRow";
import { SearchProvidersSection } from "@/components/settings/SearchProvidersSection";
import { WebSearchSection } from "@/components/settings/WebSearchSection";
import { useApiKeyManager } from "@/hooks/useApiKeyManager";
import type { Provider } from "@/lib/db/schema";

const services = [
  ["brave", "Brave Search", "BSA-", "Konuya göre web kaynakları bulur.", "Find web sources by topic."],
  ["exa", "Exa", "exa-", "Anlama göre arama yapar ve sayfa içeriğini getirir.", "Search by meaning and retrieve page content."],
  ["tavily", "Tavily", "tvly-", "Web araması yapar ve sonuçlardan metin çıkarır.", "Search the web and extract text from results."],
  ["firecrawl", "Firecrawl", "fc-", "Web sayfalarını ve arşivleri okunabilir metne dönüştürür.", "Convert web pages and archives to readable text."],
  ["diffbot", "Diffbot", "diffbot-token-", "Makalelerin başlığını, yazarını ve tam metnini çıkarır.", "Extract the title, author and body of an article."],
  ["brightdata", "Bright Data", "brd-", "Web Unlocker üzerinden sayfa içeriğini getirir. Varsayılan bölge web_unlocker.", "Retrieve pages through Web Unlocker. The default zone is web_unlocker."],
  ["jina", "Jina Reader", "jina_", "Sayfaları Markdown’a dönüştürür. Daha yüksek kullanım sınırı için anahtar ekleyebilirsin.", "Convert pages to Markdown. Add a key for higher rate limits."],
] as const;
const providers: Provider[] = services.map(([provider]) => provider);

export default function ResearchSettingsPage() {
  const t = useTranslations("settings");
  const pick = useLocalePick();
  const keys = useApiKeyManager(providers);

  return (
    <SettingsPage title={t("nav.research")}
      description={pick("Kaynak ararken hangi servislerin kullanılacağını ve sohbette web aramasının nasıl çalışacağını belirle.",
        "Choose which services find sources and how web search works in chat.")}>
      <SearchProvidersSection keys={keys} />
      <SettingsSection title={pick("Arama ve içerik çıkarma anahtarları", "Search and extraction keys")}>
        <VaultBanner />
        <SettingsGroup>
          {services.map(([provider, title, prefix, tr, en]) => (
            <ApiKeyRow key={provider} title={title} desc={pick(tr, en)}
              placeholder={prefix + "••••••••••••"} provider={provider} keys={keys} />
          ))}
        </SettingsGroup>
      </SettingsSection>
      <WebSearchSection />
    </SettingsPage>
  );
}
