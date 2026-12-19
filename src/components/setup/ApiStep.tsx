"use client";

import { ArrowRight, Check, ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { DynamicKeyField, PresetChooser } from "@/components/setup/PresetChooser";
import { SetupStepFooter, SetupStepHeader } from "@/components/setup/SetupStepLayout";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/Toast";
import { resolveChatCredentialForPreset } from "@/lib/ai/anthropic-credential";
import { testApiKey } from "@/lib/ai/upstream/test-key";
import { listStoredProviders, setApiKey } from "@/lib/db/api-keys-repo";
import { useLocalePick } from "@/i18n/IntlProvider";
import {
  getQuickStartPreset,
  type QuickStartPreset,
  type QuickStartPresetId,
} from "@/lib/ai/quick-start-presets";
import { type Provider } from "@/lib/db/schema";
import { markSetupComplete } from "@/lib/setup-completion";
import { type ModelBindings, usePrefs } from "@/stores/prefs";

type ManualProvider = "anthropic" | "claude-code-oauth" | "openai" | "firecrawl";
type Entry = { provider: QuickStartPreset["providerId"] | ManualProvider; title: string; key: string };
type Pick = (tr: string, en: string) => string;

type ManualField = {
  provider: ManualProvider;
  title: string;
  description: string;
  placeholder: string;
};

function manualFields(pick: Pick): ManualField[] {
  return [
    {
      provider: "anthropic",
      title: pick("Anthropic API anahtarı", "Anthropic API key"),
      description: pick(
        "Kullandıkça ücretlendirilir. Anthropic Console'dan alınır.",
        "Pay per use. Created in the Anthropic Console.",
      ),
      placeholder: "sk-ant-api03-…",
    },
    {
      provider: "claude-code-oauth",
      title: pick("Claude Code aboneliği", "Claude Code subscription"),
      description: pick(
        "Terminalde `claude setup-token` çalıştır ve çıkan belirteci yapıştır. Erişim ilk sohbette kontrol edilir.",
        "Run `claude setup-token` in a terminal and paste the token. Access is checked on your first chat.",
      ),
      placeholder: "sk-ant-oat01-…",
    },
    {
      provider: "openai",
      title: "OpenAI",
      description: pick(
        "Embedding ve ses dökümü için kullanılır.",
        "Used for embeddings and audio transcripts.",
      ),
      placeholder: "sk-proj-…",
    },
    {
      provider: "firecrawl",
      title: "Firecrawl",
      description: pick(
        "Web sayfalarını daha temiz içe aktarır. Olmadan da sayfa eklenebilir.",
        "Imports web pages more cleanly. Pages can be added without it.",
      ),
      placeholder: "fc-…",
    },
  ];
}

type Props = {
  onContinue: () => void;
  onBack: () => void;
};

export function ApiStep({ onContinue, onBack }: Props) {
  const t = useTranslations("setup");
  const pick = useLocalePick();
  const { toast } = useToast();
  const auth = usePrefs((s) => s.preferredAnthropicAuth);
  const strictAuth = usePrefs((s) => s.strictAnthropicAuth);
  const [stored, setStored] = useState<Provider[]>([]);
  const [selectedId, setSelectedId] = useState<QuickStartPresetId | null>(null);
  const [keyValue, setKeyValue] = useState("");
  const [drafts, setDrafts] = useState<Partial<Record<ManualProvider, string>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ provider?: Provider; message: string } | null>(null);
  const active = useRef(false);

  const loadError = pick(
    "Kayıtlı anahtarlar okunamadı. Tekrar denemek için sayfayı yenile.",
    "Could not read saved keys. Reload this page to try again.",
  );

  // Only load provider names. A blank field must never clear a saved key.
  useEffect(() => {
    active.current = true;
    void listStoredProviders().then((providers) => {
      if (active.current) setStored(providers);
    }).catch(() => {
      if (active.current) setError({ message: loadError });
    });
    return () => { active.current = false; };
  }, [loadError]);

  const preset = selectedId ? getQuickStartPreset(selectedId) : undefined;
  const fields = manualFields(pick);
  const manualEntries = fields.flatMap(({ provider, title }) => {
    const key = drafts[provider]?.trim();
    return key ? [{ provider, title, key }] : [];
  });
  const hasManualDrafts = manualEntries.length > 0;
  const hasDraft = hasManualDrafts || !!keyValue.trim();
  const hasStoredKey = stored.some((provider) =>
    ["anthropic", "claude-code-oauth", "openai", "google-gemini", "groq", "openrouter"].includes(provider),
  );
  const useOAuth = stored.includes("claude-code-oauth") &&
    (auth === "oauth" || (!strictAuth && !stored.includes("anthropic")));
  const hasAnthropicKey = stored.includes("anthropic") && (!strictAuth || auth === "api-key");
  const isStored = (p: QuickStartPreset) => p.requiresKey && (
    p.providerId === "anthropic" ? useOAuth || hasAnthropicKey : stored.includes(p.providerId)
  );
  const usesStoredOAuth = preset?.providerId === "anthropic" && !keyValue.trim() && useOAuth;
  const needsKey = preset?.requiresKey && !isStored(preset) && !keyValue.trim();
  const action = preset
    ? preset.requiresKey && !usesStoredOAuth
      ? pick("Bağla ve devam et", "Connect and continue")
      : pick("Ayarla ve devam et", "Set up and continue")
    : hasManualDrafts
      ? pick("Kaydet ve devam et", "Save and continue")
      : hasStoredKey ? t("devam") : t("bu_adimi_atla");

  function resetSelection() {
    setSelectedId(null);
    setDrafts({});
    setKeyValue("");
    setError(null);
  }

  async function submit() {
    if (busy || needsKey) return;
    if (!preset && !hasManualDrafts) return onContinue();

    setError(null);
    setBusy(true);
    try {
      const entries: Entry[] = preset ? [] : manualEntries;
      if (preset?.requiresKey) {
        const key = keyValue.trim();
        if (key) {
          entries.push({ provider: preset.providerId, title: preset.label, key });
        } else {
          const credential = await resolveChatCredentialForPreset(preset.providerId);
          if (!active.current) return;
          if (!credential) {
            setError({ message: pick(
              "Kayıtlı anahtar kullanılamıyor. Yeni bir anahtar gir veya Ayarlar'dan erişimi kontrol et.",
              "The saved key is unavailable. Enter a key or check access in Settings.",
            ) });
            return;
          }
          entries.push({
            provider: credential.authKind === "oauth" ? "claude-code-oauth" : preset.providerId,
            title: preset.label,
            key: credential.apiKey,
          });
        }
      }

      // Validate the entire selection before writing any credentials or preferences.
      for (const { provider, title, key } of entries) {
        const result = await testApiKey({ provider, key });
        if (!active.current) return;
        if (result.ok !== true || (result.skipped && provider !== "claude-code-oauth")) {
          const rejected = key.length < 8 || result.status === 401 || result.status === 403;
          setError({
            provider,
            message: rejected
              ? pick(`${title} için girilen anahtar kabul edilmedi. Anahtarı ve erişim izinlerini kontrol et.`,
                  `The key for ${title} was rejected. Check the key and its permissions.`)
              : pick(`${title} doğrulanamadı. Anahtarı ve bağlantını kontrol edip tekrar dene.`,
                  `Could not verify ${title}. Check your key and connection, then try again.`),
          });
          return;
        }
      }

      // Never rewrite a saved credential used for verification.
      if (!preset || keyValue.trim()) {
        for (const { provider, key } of entries) {
          await setApiKey(provider, key);
          if (!active.current) return;
        }
      }
      if (preset) {
        const prefs = usePrefs.getState();
        prefs.setProviderEnabled(preset.providerId, true);
        if (preset.providerId === "anthropic" && keyValue.trim()) {
          prefs.setPreferredAnthropicAuth("api-key");
        }
        for (const [task, model] of Object.entries(preset.defaultBindings)) {
          if (model) prefs.setModelBinding(task as keyof ModelBindings, model);
        }
      }
      markSetupComplete();
      toast({
        variant: "success",
        title: preset
          ? pick(`${preset.label} modelleri ayarlandı`, `${preset.label} models configured`)
          : pick("Anahtarlar kaydedildi", "Keys saved"),
        ...(entries.some((entry) => entry.provider === "claude-code-oauth") && {
          description: pick("Claude Code erişimini ilk sohbette kontrol edebilirsin.",
            "You can check Claude Code access in your first chat."),
        }),
      });
      onContinue();
    } catch {
      if (active.current) setError({ message: pick(
        "Kurulum tamamlanamadı. Bağlantını ve cihazın anahtar depolama izinlerini kontrol et.",
        "Setup failed. Check your connection and device key storage permissions.",
      ) });
    } finally {
      if (active.current) setBusy(false);
    }
  }

  return (
    <section>
      <SetupStepHeader
        step={2}
        title={pick("Bir yapay zekâ sağlayıcısı bağla", "Connect an AI provider")}
        description={pick(
          "Sohbet, kart ve quiz üretimi seçtiğin sağlayıcıyla çalışır. Anahtarın bu cihazda saklanır.",
          "Chat, flashcards and quizzes run on the provider you choose. Your key is stored on this device.",
        )}
      />

      <fieldset className="mt-7 min-w-0" disabled={busy}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold text-ink">
            {pick("Sağlayıcını seç", "Choose your provider")}
          </h2>
          {preset || hasManualDrafts ? (
            <Button size="sm" variant="ghost" onClick={resetSelection}>
              {hasDraft
                ? pick("Girişi temizle", "Clear input")
                : pick("Seçimi kaldır", "Clear selection")}
            </Button>
          ) : null}
        </div>
        <p className="mt-1 text-[13.5px] leading-5 text-ink-3">
          {hasDraft
            ? pick("Sağlayıcıyı değiştirmek için önce girişi temizle.",
                "Clear your input first to change providers.")
            : pick("Modeller senin için ayarlanır. Sonradan Ayarlar'dan değiştirebilirsin.",
                "Models are set up for you. You can change them later in Settings.")}
        </p>
        <fieldset disabled={hasDraft} className="mt-4 min-w-0 disabled:opacity-70">
          <PresetChooser
            selectedId={selectedId}
            onSelect={(id) => {
              setSelectedId(id);
              setKeyValue("");
              setError(null);
            }}
            isPresetConfigured={isStored}
          />
        </fieldset>
        {preset ? (
          <div className="mt-4 rounded-[var(--radius-lg)] border border-rule bg-paper-2 p-4 sm:p-5">
            <DynamicKeyField
              preset={preset}
              value={keyValue}
              onChange={(value) => {
                setKeyValue(value);
                setError(null);
              }}
              invalid={!!error?.provider}
              inputId="quickstart-key"
              hasStoredKey={isStored(preset)}
            />
          </div>
        ) : (
          <details className="group mt-6 overflow-hidden rounded-[var(--radius-lg)] border border-rule bg-paper-2">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent sm:px-5 [&::-webkit-details-marker]:hidden">
              <span className="min-w-0">
                <span className="block text-[14.5px] font-semibold leading-5 text-ink">
                  {pick("Anahtarları elle gir", "Enter keys manually")}
                </span>
                <span className="mt-1 block text-[13.5px] leading-5 text-ink-3">
                  {hasManualDrafts
                    ? manualEntries.map(({ title }) => title).join(" · ")
                    : pick("Birden fazla anahtar ekleyebilirsin. Boş bıraktığın alanlarda kayıtlı anahtarlar korunur.",
                        "Add several keys at once. Leave fields blank to keep saved keys.")}
                </span>
              </span>
              <ChevronDown
                className="h-4 w-4 shrink-0 text-ink-3 transition-transform duration-150 group-open:rotate-180"
                aria-hidden
              />
            </summary>
            <div className="divide-y divide-rule border-t border-rule">
              {fields.map((field) => (
                <ManualKeyRow
                  key={field.provider}
                  field={field}
                  saved={stored.includes(field.provider)}
                  value={drafts[field.provider] ?? ""}
                  invalid={field.provider === error?.provider}
                  onChange={(value) => {
                    setDrafts((prev) => ({ ...prev, [field.provider]: value }));
                    setError(null);
                  }}
                  pick={pick}
                />
              ))}
            </div>
          </details>
        )}
      </fieldset>

      {preset?.requiresKey || hasManualDrafts ? (
        <p className="mt-3 text-[13px] leading-5 text-ink-3">
          {usesStoredOAuth || (hasManualDrafts && manualEntries.every((e) => e.provider === "claude-code-oauth"))
            ? pick("Claude Code erişimi ilk sohbette kontrol edilir.",
                "Claude Code access is checked on your first chat.")
            : pick("Sağlayıcıya kısa bir test isteği gönderilir. Küçük bir ücret oluşabilir.",
                "A short test request is sent to the provider. A small charge may apply.")}
          {preset?.providerId === "anthropic" && keyValue.trim() && auth === "oauth" ? (
            <> {pick("Sohbetlerde bu API anahtarı öncelikli olacak.",
              "This API key will become your preferred sign-in method for chats.")}</>
          ) : null}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-4 rounded-[10px] border border-err/30 bg-err/5 px-4 py-3 text-[14px] text-err">
          {error.message}
        </p>
      ) : null}
      <SetupStepFooter onBack={onBack} backDisabled={busy}>
        <Button
          variant={preset || hasManualDrafts || hasStoredKey ? "primary" : "default"}
          onClick={() => void submit()}
          disabled={!!needsKey}
          loading={busy}
        >
          {action}
          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </Button>
      </SetupStepFooter>
    </section>
  );
}

type ManualKeyRowProps = {
  field: ManualField;
  saved: boolean;
  invalid: boolean;
  value: string;
  onChange: (value: string) => void;
  pick: Pick;
};

function ManualKeyRow({ field, saved, value, invalid, onChange, pick }: ManualKeyRowProps) {
  const inputId = `setup-key-${field.provider}`;
  return (
    <div className="px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={inputId} className="text-[14.5px] font-semibold leading-5 text-ink">
          {field.title}
        </label>
        {saved ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-ok/40 bg-ok/10 px-2 py-0.5 text-[11.5px] font-medium text-ok">
            <Check className="h-3 w-3" aria-hidden />
            {pick("Kayıtlı", "Saved")}
          </span>
        ) : null}
      </div>
      <p className="mt-1 text-[13.5px] leading-5 text-ink-3">{field.description}</p>
      <Input
        id={inputId}
        className="mt-3"
        type="password"
        variant="mono"
        autoComplete="off"
        spellCheck={false}
        invalid={invalid}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={saved ? pick("Değiştirmek için yeni anahtar gir", "Enter a new key to replace") : field.placeholder}
      />
    </div>
  );
}
