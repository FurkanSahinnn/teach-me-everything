# Özellikler

Uygulamanın bugün çalışan sayfaları ve özellikleri. Mimari için [ARCHITECTURE.md](ARCHITECTURE.md), dosya haritası için [CODEMAPS](CODEMAPS/frontend.md), tasarım token'ları için [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) belgesine bakın.

Bileşen yolları `src/components/<alan>/` altındadır, repo'lar `src/lib/db/` altında, AI modülleri `src/lib/ai/` altındadır. "Binding", kullanıcı tercihlerindeki `modelBindings` anahtarıdır (`src/stores/prefs.ts`): `chat`, `summary`, `quick`, `flashcardGen`, `roadmapGen`, `analysisExtract`, `analysisSynthesize`, `analysisCritique`, `embedPresetId`, `researchProvider`. Veri tamamen cihazdadır (Dexie, şema `src/lib/db/schema.ts`).

## Rota haritası

| Rota | Dosya |
|---|---|
| `/` | `src/app/page.tsx` |
| `/dashboard`, `/today`, `/workspaces`, `/settings` | `src/app/<ad>/page.tsx` |
| `/setup/[step]` | `src/app/setup/[step]/page.tsx` |
| `/w/[id]` | `src/app/w/[id]/page.tsx` |
| `/w/[id]/read/[sourceId]` | `src/app/w/[id]/read/[sourceId]/page.tsx` |
| `/w/[id]/chat`, `notes`, `cards`, `quiz`, `map`, `research` | `src/app/w/[id]/<ad>/page.tsx` |
| `/w/[id]/study`, `/w/[id]/study/[lessonId]`, `/w/[id]/study/journal` | `src/app/w/[id]/study/...` |
| `/w/[id]/audio`, `/w/[id]/audio/[podcastId]` | Ses özeti arşivi ve podcast oynatıcı |
| `/w/[id]/roadmap`, `/w/[id]/roadmap/[roadmapId]` | `src/app/w/[id]/roadmap/...` |
| `/w/[id]/analysis`, `/w/[id]/analysis/[analysisId]` | `src/app/w/[id]/analysis/...` |

Çalışma alanı rotaları statik export nedeniyle `useRouteParams()` ile okunur; ayrıntı için [STATIC_EXPORT_WORKSPACE_ROUTING.md](STATIC_EXPORT_WORKSPACE_ROUTING.md).

## Landing (`/`)

Tanıtım sayfası. `Brand` (shell) ve `FirstRunGate` (setup) kullanır; ilk çalıştırmada kurulum sihirbazına yönlendirmek `FirstRunGate`'in işidir. Veri ve AI çağrısı yok.

## Dashboard (`/dashboard`)

Çalışma alanı kartları, öğrenme ipuçları, bugün ve son aktivite bölümleri. Bileşenler: `AppShell`, `WorkspaceCard`, `WorkspaceFormModal`. Bugün tekrar edilecek kart varsa üstte `/today` sayfasına götüren bant görünür (`TodayStartBanner`). Okur: `workspaces` (`useWorkspaces`). Yazar: çalışma alanı oluşturma/düzenleme. İstatistikler ve son aktivite Dexie'den hesaplanır. AI yok.

## Bugün (`/today`)

Arşivlenmemiş bütün çalışma alanlarının vadesi gelen ve yeni kartlarını tek oturumda toplar.

- Sıra `lib/review/today-queue.ts` içinde kurulur: günlük sınırlar her çalışma alanına ayrı uygulanır, önce vadesi gelen, sonra yeni kartlar sorulur ve iki grupta da çalışma alanları dönüşümlü gelir. Oturum `FlashcardStudySession` ile çalışır ve her kartta çalışma alanının adı görünür.
- Sınav planı (`ExamPanel`, `lib/exam/plan.ts`): sınav tarihi olan alanlar için kalan gün, bugünün hedefleri, zayıf konular ve plan bağlantısı. Son 3 gün tekrara ayrılır. Plan daha fazla yeni kart istiyorsa günlük yeni kart sınırı yalnız o alan için yükselir (`effectiveNewLimit`; `/today` ve kartlar sayfası aynı işlevi kullanır).
- Tablolar: `workspaces`, `flashcards`, `reviewLogs`, `quizSessions`. AI yok.

## Çalışma alanları (`/workspaces`)

Çalışma alanlarını listeler; oluşturma, düzenleme, silme, arşivleme. `WorkspaceCard`, `WorkspaceFormModal` (isteğe bağlı sınav tarihi dahil), `ArchivedWorkspaces`. Arşivlenen alan menüde, aramada, sayaçlarda ve `/today` içinde görünmez; verisi durur, listeden açılır ve geri alınır. Tablo: `workspaces`. AI yok.

## Ayarlar (`/settings/*`)

Solda gruplu menü (`SettingsSidebarNav`, arama kutulu), sağda başlık + kart satırları (`SettingsPage` / `SettingsSection` / `SettingsGroup` / `SettingsRow`, `src/components/settings/layout/`). Her bölüm statik bir rota; menü ve eski `#hash` bağlantılarının yönlendirmesi `settings-nav.ts` içinde.

- `/settings` Genel: arayüz dili, AI çıktı dili (`AILocaleSection`), otomatik başlatma.
- `/settings/appearance` tema, yazı tipi, yoğunluk · `/settings/learning` SRS sınırları.
- `/settings/providers` **Sağlayıcılar** (`ProvidersManager`): solda liste (Bu bilgisayarda / Yerel sunucular / Bulut / Özel uç noktalar), her satırda durum ve açma-kapama anahtarı (`disabledProviders`; kapalı sağlayıcı model seçicilerde görünmez). Sağda ayrıntı:
  - Claude Code ve Codex CLI (`CliProviderDetail`): kurulu sürüm, oturum durumu, e-posta ve plan (ör. "Claude Max", "ChatGPT Plus"), kullanım limitleri, ikili dosya yolu, `CLAUDE_CONFIG_DIR` / `CODEX_HOME` klasörü, vekil sunucu değişkenleri. Bilgiler CLI'ların kendisinden okunur (`lib/ai/agent-status`); token dosyası okunmaz.
  - Bulut ve yerel sağlayıcılar (`ApiProviderDetail`): anahtar alanları (`ApiKeyRow`), adres, araç kullanımı, model sayısı; özel uç noktalar için bilgi ve silme. "Sağlayıcı ekle" `CustomEndpointModal` açar; özel uç noktaların model listesi sunucudan çekilir.
- `/settings/models` varsayılan model binding'leri: her görev tek satır; sağdaki seçici (`ChatModelPicker`) solda sağlayıcılar, sağda aranabilir model listesi, altta katalog durumu/yenile, özel model ID alanı ve eksik anahtar uyarısı olan bir panel açar. Embedding satırı aynı görünümde tek listeli `ListPicker` kullanır. · `/settings/embedding` `LocalEmbedModelsSection` (cihazda çalışan ONNX modellerini isteğe bağlı kurma/silme), `EmbedSection`, `RechunkSection`.
- `/settings/usage` **Kullanım** (`UsageView`): Maliyet / Token / Limitler sekmeleri, 24 saat–90 gün aralığı. Bu bilgisayardaki Claude Code ve Codex günlüklerini yalnız okuyarak (`usage_scan`) toplam, sağlayıcı ve model dökümü, günlük grafik, türe göre dağılım ve önbellek tasarrufu gösterir; maliyet liste fiyatlarıyla API tahminidir. Limitler sekmesi oturum / haftalık / model bazlı pencereleri ve sıfırlanma süresini gösterir; OpenCode için `opencode stats` özeti yer alır. Altında uygulama içi maliyet tercihleri (`CostSection`).
- `/settings/research` araştırma anahtarları, `SearchProvidersSection`, `WebSearchSection` · `/settings/audio` `TtsProviderSection`, `PodcastFeatureSection`.
- `/settings/concepts` `ConceptsSection` · `/settings/notes` `NoteEditorSection`, `VaultSection`, `DailyNotesSection`.
- `/settings/data` `ObsidianImport`, `BackupSection`, `AutoBackupSettings` (yalnız masaüstü), `QuotaSection` · `/settings/updates` `UpdatesSection` · `/settings/about`.

## Kurulum sihirbazı (`/setup/[step]`)

Dört adım: Hoş geldiniz, API anahtarları, Örnekler, Hazırsın. `WelcomeStep`, `PresetChooser`, `ExamplesStep`, `DoneStep`. Yazar: `apiKeys`, tercihler, örnek veri (yalnız Örnekler adımında açıksa, `src/lib/db/seed.ts`). AI yalnızca anahtar testi (`lib/ai/upstream/test-key`).

## Çalışma alanı özeti (`/w/[id]`)

Çalışma alanının ana sayfası: sayaçlar (kaynak, vurgu, kart), hızlı eylem kartları (okumaya başla, kart tekrarı, quiz, zihin haritası) ve kaynak tablosu.

- Vurgu sayacına basınca çalışma alanının vurguları açılır; kaynak seçilip oradan çalışılır (Okuyucu bölümündeki **Vurgulardan çalışma**).
- Kaynak tablosu: sıralama (başlık, tür, güncellenme, özel sıra), sayfalama, silme, yeniden gömme (`lib/ingest/reembed`). Masaüstü tabloda sürükle-bırak ile elle sıralama (`reorderSources`, `lib/utils/reorder`; sıra `sources.sortOrder`).
- Ekleme: `SourceUploader` (PDF, DOCX, PPTX, EPUB, MD, TXT; dosya sürükle-bırak dahil), `AddUrlModal` (URL, DOI, arXiv, YouTube), `SearchSourcesModal` (konu araması), `GenerateScriptModal` (podcast betiği, `podcast/`).
- PPTX: slaytlar gösterim sırasıyla okunur; başlık, maddeler, tablolar, SmartArt metni ve işaretlenmiş konuşmacı notları alınır. Her parça tek slayttan gelir ve `page` alanında slayt numarasını taşır ("slayt 12"). Gizli slaytlar atlanır ama numaraları korunur. Aynı başlığı taşıyan slaytların bölüm adına numara eklenir, çünkü alıntılar bölüm adıyla çözülür.
- EPUB 2/3: bölümler okuma sırasıyla alınır; kapak, içindekiler ve `linear="no"` ekler atlanır. Kitap adı, yazar ve dil üst veriden gelir. E-kitapta sabit sayfa olmadığından sayfa numarası gösterilmez; pasajın yeri bölüm adıdır. DRM korumalı kitaplar açık bir iletiyle reddedilir.
- PPTX ve EPUB'da görseller alınmaz; metni olmayan dosya "hazır" olmaz, hata iletisi gösterir. Sınırlar: dosya 100 MB, açılmış metin 150 MB (`DOCUMENT_LIMITS`). Eski `.ppt` için `.pptx` olarak kaydetme önerilir.
- Kaynak eklendikten sonra `SourceNextSteps` sıradaki adımı önerir: oku, kart üret (`/w/[id]/cards?generate=<sourceId>`), quiz çöz (`/w/[id]/quiz?source=<sourceId>`). Bağlantılar pencereyi yalnız açar; AI çağrısı kullanıcı onaylayınca başlar.
- Sınav tarihi ve gün gün plan: `ExamOverview` (`?plan=1` planı açık getirir).
- Okur/yazar: `sources`, `chunks`, `sourceBlobs`, `highlights`, `flashcards`, `podcasts`.
- AI: gömme `embedPresetId`; URL içe aktarma `researchProvider`; podcast betiği `chat` binding'i.

## Okuyucu (`/w/[id]/read/[sourceId]`)

Kaynak okuyucu ve kaynağa bağlı sohbet. Masaüstünde yan yana, mobilde Kaynak/Sohbet sekmesi.

- Okuma: `PdfViewer` (`sources/`, PDF), `MarkdownPreview` (diğer türler; uzak resimler tıklanınca yüklenir), `TweaksPanel` (görünüm).
- Seçim araç çubuğu (`ReaderSelectionToolbar`) okuma görünümünde ve orijinal PDF'te aynıdır: sor (Ctrl/Cmd+Shift+A), vurgula, nota ekle, karta ekle. PDF'ten vurgulanan, nota ya da karta eklenen metinde satır sonları ve satır sonunda bölünen sözcükler birleştirilir.
- PDF vurguları: yer, sayfa numarası ve döndürülmemiş sayfanın oranları olarak `highlights.pdfRects` alanında saklanır; yakınlaştırma ve döndürme bunu değiştirmez. Vurguya tıklayınca **Vurguyu kaldır** çıkar. Vurgu, metni ve çevresi iki tarafta da aynıysa (`lib/reader/quote-match.ts`) iki görünümde birden görünür; emin olunamazsa yalnız yapıldığı görünümde kalır. Kaynak yeniden bölününce metni bulunan vurgular yeni parçalara bağlanır.
- Sohbet: `ChatThreadSidebar`, `ChatBubble`, `CitationChip` (tıklanınca ilgili parçaya atlar, `.citation-pulse`), `WebCitationChip` (`ChatBubble` içinde) / `WebCitationPeekModal`. İstek sahibi `ChatSession` (`useChatSession`): uygulama içi gezinme akışı iptal etmez; yazımı `stream-writer` yapar.
- Araçlar (`lib/ai/tools.ts`, `tool-handlers.ts`): `add_flashcard`, `open_citation`. Ayrıca sohbeti çatallama, `GenerateBatchModal` ile toplu kart, `SaveJournalEntryModal` ile günlüğe kayıt.
- Okur/yazar: `chunks`, `highlights`, `chatThreads`, `chatMessages`, `flashcards`, `notes`, `studyJournalEntries`.
- AI: `chat` binding'i; RAG `lib/ai/retrieval` (`topKChunks`); isteğe bağlı web araması (`lib/ai/web-search`; anahtar yalnız web aramasını destekleyen sağlayıcıda etkindir); araştırma içe aktarma `researchProvider`.

### Vurgulardan çalışma

Okuyucu araç çubuğundaki **Vurgular** düğmesi (`HighlightsModal`, `components/highlights/`) kaynağın vurgularını belge sırasıyla listeler: metin, bölüm, sayfa ve varsa kullanıcının notu. Vurgular tek tek veya topluca seçilir, **Kaynakta aç** ile okuyucuda o pasaja gidilir, ikinci basışta silinir.

- **Kart üret** `GenerateBatchModal` (`flashcardGen`) ve öneri onayını, **Quiz oluştur** `HighlightQuizModal` ve quiz ekranıyla ortak `useQuizGeneration` (`chat`) akışını kullanır. Tahmini maliyet görünür, AI çağrısı üretim düğmesine basınca başlar. Modele yalnız seçilen vurgular, kullanıcının notları ve vurgunun çevresindeki kısa metin gider; istem hangi kısmın vurgulandığını söyler (`lib/ai/prompts/highlights.ts`). Vurgulanan metin yetmezse istenenden az öğe üretilebilir.
- Her vurgu numaralı gönderilir ve modelin yazdığı numara kayıttan önce vurgunun gerçek parça kimliğine çevrilir (`lib/highlights/passages.ts`). Kaynak yeniden bölündüyse vurgu metniyle aranır; metin tek bir parçada geçiyorsa oraya bağlanır, aksi halde kart ya da soru yalnız kaynağa bağlanır.
- **Not oluştur** AI kullanmaz: seçilen vurguları alıntı olarak, notları altlarında ve `[[source:…]]` bağlantısıyla yeni bir nota yazar.

## Çalışma alanı sohbeti (`/w/[id]/chat`)

Çok kaynaklı sohbet: `WorkspaceChatPanel`, `useWorkspaceChat` (`lib/ai/runners/workspace-chat-runner.ts`). `ContextBar` bağlam çipleri (Kaynaklar, Notlar, Kavramlar, Roadmap, Performans) ve web araması anahtarı; `SourceScopePicker` ile kaynak kapsamı. Bağlam blokları `lib/ai/context/` altında token bütçesiyle eklenir. Araç: yalnız `add_flashcard` (`generate_flashcards` / `generate_quiz` tanımlı ama bilerek sunulmuyor). Okur/yazar: `sources`, `chunks`, `chatThreads`, `chatMessages`. AI: `chat` binding'i.

**Obsidian kasası çipi** yalnız içe aktarılmış kasası olan alanda görünür. `VaultScopePicker` ile kasa, klasör veya tek tek notlar seçilir. Kapsam seçilince besteci üstünde `VaultConsentBanner` çıkar: sağlayıcı ve modeli, kapsamı ve not sayısını gösterir. **Bu sohbet için izin ver** onayı o sohbete ve o sağlayıcıya bağlanır (`chatThreads.vaultScope` / `vaultConsent`). Onay yoksa veya sağlayıcı değiştiyse runner hiçbir mesaj yazmadan ve sağlayıcıyı çağırmadan durur. Kasa çipi kapalı olsa da önceki yanıtları kasaya dayanan bir sohbet yeni sağlayıcıya ancak yeni onayla gider.

- Her soruda kapsamdaki notlar Dexie’den o an okunur ve oturumluk `LocalIndex` ile en çok altı alıntı seçilir. Vektör modeli ve kalıcı dizin yoktur. Modele yalnız numaralı alıntı metni gider, not yolları gitmez.
- Gönderilen alıntılar yanıtla birlikte `chatMessages.vaultExcerpts` alanına kaydedilir. Yanıtın altındaki **Kasandan gönderilenler** listesi tam metni gösterir. `[§vault:N]` atıfı notu ilgili satırda açar. Not değiştiyse kayıtlı satırda açılır. Not silindiyse bir uyarı çıkar, alıntı listede kalır.
- Eşleşen not yoksa yanıt “kasandan hiçbir şey gönderilmedi” notuyla başlar. Gönderilen alıntılardan hiçbiri geçerli numarayla atıf almazsa yanıtın sonuna “notlarındaki alıntılara dayanmıyor” notu eklenir.
- Kapsam, sohbette ilk kasa yanıtından sonra sabitlenir; değiştirmek için yeni sohbet açılır. Önceki turların atıf numaraları geçmişten çıkarılarak gönderilir.
- Yedek geri yüklenince sohbetlerin kasa kapsamı ve onayı kaldırılır. Alıntılar kopyalanan notlara yeniden bağlanır.

## Notlar (`/w/[id]/notes`)

Obsidian tarzı üç bölmeli çalışma alanı. Sol: `NoteTree` / `TagPanel` (yeniden boyutlanır, gizlenir; mobilde çekmece). Orta: `NoteHeader` (klasör yolu, Canlı / Kaynak / Okuma anahtarı, odak modu, `EmbedAsSourceButton` / `EmbedAsSourceMenu`) ve `NoteEditor` ya da `NoteReadingView`. Sağ: `OutlinePanel` üstte, `BacklinksPanel` altta. Bölme genişlikleri ve açık/kapalı durumu `prefs.noteEditor` içinde.

- **Editör** (CodeMirror 6, `lib/notes/live-preview/`): canlı önizleme başlıkları, madde işaretlerini, işaretli görevleri, callout'ları (katlanır), tabloları, yatay çizgiyi, resimleri, KaTeX matematiği, dipnotları ve wikilink'leri (çözülmeyen bağlantı soluk) işler; imleç satırında ham markdown görünür, editör odakta değilken her şey işlenir. `==vurgu==` için Lezer uzantısı (`highlight-syntax.ts`); token renkleri `highlight-style.ts`.
- **Code Styler** (`lib/notes/code-styler/`, `live-preview/code-block.ts`, okuma için `lib/markdown/code-styler.ts`): fence parametreleri `title:`, `ln:`, `hl:`, `fold`, `wrap`/`unwrap`, `ignore`; başlık, dil, satır numarası, kopyala, katla. Diller `@codemirror/language-data` ile tembel yüklenir.
- **Renkli metin ve biçim** (`lib/notes/format-edits.ts`, `format-commands.ts`, `inline-html-tags.ts`): `<span style="color:…">`, `<mark style="background:…">`, `<u>`, `<sup>`, `<sub>`, `<p align>` / `<center>`; Obsidian eklentileriyle uyumlu. Okuma görünümü yalnız doğrulanmış etiketleri yeniden üretir (`inline-html-allowlist.ts`, `html: false` korunur).
- **Araç çubuğu** (`components/notes/toolbar/`): tek satırlık şerit, sığmayanlar » menüsüne (`toolbar-layout.ts`); başlık, renk ve vurgu paletleri, hizalama, callout, tablo ızgarası, kod bloğu, matematik, dipnot, biçim boyacısı. Konum: üstte / seçimde / ikisi / gizli.
- **Durum çubuğu** (`editor/EditorStatusBar.tsx`): kelime, karakter, okuma süresi, kayıt durumu, editör genişliği kaydırıcısı (not bazında `editor-width: 0-100` frontmatter'ı geçersiz kılar).
- Kısayollar: Ctrl+B/I/U, Ctrl+Shift+X üstü çizili, Ctrl+Shift+H vurgu, Ctrl+. / Ctrl+, üst/alt simge, Ctrl+K bağlantı, Ctrl+Enter görev, Ctrl+Alt+1-6 başlık, Ctrl+E okuma görünümü (web'de tarayıcı kısayolu öne geçebilir). Boş liste maddesinde Enter Obsidian gibi girintiyi azaltır ya da listeyi bitirir (`list-keymap.ts`).

Uzak resimler hem canlı önizlemede hem okuma görünümünde kendiliğinden yüklenmez. Masaüstünde işletim sisteminden açılan `.md` dosyası (dosya ilişkilendirmesi, "Birlikte aç") açık çalışma alanına not olarak eklenir (`DeepLinkMount`; en çok 5 MB).

### Klasörle senkron (vault, yalnız masaüstü)

Ayarlar → Notlar'da bir kök klasör seçilir (`VaultSection`, `VaultSetupModal`). Her çalışma alanı kökün altında kendi klasörünü alır; not klasörleri alt klasör, notlar `.md` dosyası olur. Senkron çalışma alanı açıkken iki yönlü çalışır. Diskte silinen dosya notu silmez. Uygulamada silinen notun dosyası, diskte değişmediyse, `.trash/` klasörüne taşınır. İki taraf da değiştiyse seçili çakışma ilkesi (son yazan / her zaman disk / her zaman uygulama) uygulanır; diğer sürüm kopya not olarak ya da geri al eylemiyle korunur. Klasördeki yeni `.md` dosyaları nota dönüşür. Kökün altındaki bağlantılar (symlink, junction) izlenmez; onların ardındaki dosyalara dokunulmaz. Kod: `src/lib/vault/`.

Tablolar: `notes`, `noteFolders`, `sources`, `concepts`, `vaultFiles`, `vaultWorkspaces`. Gömme `embedPresetId` ile. Üretken AI çağrısı yalnızca klasörden çalışma akışında ve kullanıcı onayından sonra yapılır (aşağıya bak).

### Klasörden çalışma materyali

Not ağacında bir klasörün menüsündeki **Bu klasörden çalış…** eylemi kart veya quiz üretir. Eylem her klasörde vardır. Salt okunur bağlı kasa klasörlerinin menüsünde yalnızca bu eylem bulunur. Bağlı kasa notlarının menüsü açılmaz.

- Klasör ve alt klasörlerindeki notlar o anda okunur ve sohbetteki kasa aramasıyla aynı bölümlere ayrılır. YAML özellikleri ve ekler gönderilmez. Satır numaraları notun kendi satırlarıdır.
- Onay penceresi gönderilecekleri gösterir: klasör, not ve bölüm sayısı, tahmini token, alıcı sağlayıcı ve model, model sınırı ve fiyat tablosu modeli tanıyorsa tahmini maliyet. Kasada bulunamayan ve boş notlar nedeniyle listelenir. Notlar tek tek veya alt klasör olarak çıkarılabilir.
- Sınır bağlam penceresinin yarısıdır, en fazla 100 bin token. Penceresi bilinmeyen modelde 16 bin tokendir. Tek başına sınırı aşan not seçilemez, toplamı aşan seçim onaylanamaz. Hiçbir not kırpılmaz.
- Onay her üretim için ayrıdır ve saklanmaz. Sağlayıcıya, klasöre ve gözden geçirilen metnin özetine bağlıdır. `src/lib/folder-study/run.ts` sağlayıcı çağrısından ve kayıttan önce notları yeniden okur. Sağlayıcı, klasör veya metin değiştiyse ya da seçimde klasör dışı not varsa gönderim yapılmaz.
- Kartlar `flashcardGen`, quiz `chat` modeliyle üretilir. Kartlar klasör adıyla bir desteye önerilir. Kart `notePassages`, quiz sorusu `notePassage` alanında dayandığı bölümü aynen saklar. `generatedFrom.notes` ve `notesOrigin` hangi notların hangi sağlayıcıya gittiğini kaydeder. Bölüm göstermeyen kart önerilerde işaretlenir.
- Bağlantı notu ilgili satırda açar. Not değiştiyse kayıtlı satırda açar ve bunu söyler. Not silindiyse veya aktarım geri alındıysa saklanan alıntı kalır. Yedekten geri yüklemede not ve klasör kimlikleri yeniden eşlenir. Yeni tablo ve şema sürümü yoktur.
- Kaynaktan üretimde olduğu gibi, pencere kapanınca veya sayfadan çıkılınca devam eden üretim iptal edilir. İki dilli ("İkisi") içerik seçeneği bu akışta yoktur.

Kod `src/lib/folder-study/` ve `src/components/folder-study/` altında. Menü `src/components/notes/NoteTreeMenu.tsx` içinde.

### Obsidian kasasından geçiş

**Notlar → Obsidian’dan içe aktar** veya **Ayarlar → Veri ve depolama → Obsidian’dan içe aktar** yolunu izle. Kasa klasörünü seç, alt klasörleri ve ekleri gözden geçir, hedef çalışma alanını belirle. Varsayılan hedef kasa adıyla yeni bir alandır. Obsidian kurulumu yalnızca **Obsidian’da aç** eylemi için gerekir.

- **Bir kez içe aktar** düzenlenebilir kopyalar oluşturur. Aynı klasörü aynı alana tekrar aktarmak mevcut kopyaların üzerine yazmaz. Yarım kalan işlem için aynı kaynağı ve hedefi seç. **Aktarım geçmişi** üzerinden raporu inceleyebilir, düzenlenmemiş kopyaları geri alabilirsin.
- **Salt okunur bağla** masaüstünde çalışır. Çalışma alanı açılınca ve açıkken dosya değişiklikleri taranır. Bulunamayan notlar işaretlenir ve aramadan çıkarılır. Klasör izni kaybolursa geçmişten aynı klasöre yeniden izin ver. Bağlantıyı keserken yerel kopyaları tutabilir veya kaldırabilirsin. Kaynak kasayı TME’nin iki yönlü eşitleme klasöründen ayrı tut.
- Dosya başına sınır Markdown için 5 MiB, desteklenen görsel veya PDF için 50 MiB. Gizli klasörler ve sembolik bağlantılar izlenmez. Notlar kaynak metniyle saklanır. Dataview sorguları çalıştırılmaz. Okuma görünümünde aynı adlı hedefler arasında seçim yapabilir, bir bağlantıdan başlığa, bloğa veya eke gidebilirsin.
- İçe aktarılan notlarla sohbet, çalışma alanı sohbetindeki **Obsidian kasası** çipiyle yapılır (yukarıya bak). İçe aktarılan notlar genel sohbetin otomatik not bağlamına eklenmez.

İçe aktarma kodu `src/lib/obsidian/`, `src/lib/db/obsidian.ts` ve `src/components/obsidian/` altında. Dexie v31 ile `obsidianVaults`, `obsidianAssets` ve `obsidianRuns` eklenir. Standart yedek not metnini ve klasörleri taşır. Ek dosyalar, bağlantı izinleri ve aktarım geçmişi cihazda kalır. Yedek geri yüklenince kaynak klasöre otomatik bağlanılmaz.

## Kartlar (`/w/[id]/cards`)

SM-2 aralıklı tekrar (`lib/srs/sm2`). Desteler, vadesi gelenler ve deste bazlı tekrar oturumu; günlük yeni/tekrar sınırları tercihlerden gelir. Klavye: 1-4 derecelendirme, Boşluk çevir, E düzenle, Ctrl/Cmd+Z geri al. Bileşenler: `FlashcardEditModal`, `GenerateBatchModal` (`flashcardGen`), `FlashcardProposalModal`, `LeechBadge`, `IntervalHistogram` (`srs/`). Not klasöründen üretilen kartlarda cevap açılınca kaynak notun bağlantısı (`PassageLink`) görünür. Tablolar: `decks`, `flashcards`, `reviewLogs`, `sources`, `chunks`.

**Kaynağa dönüş** (`SourcePassage`, `lib/db/source-passage.ts`): kaynaktan üretilen kartta cevap açılınca kaynağın adı ve bölümü görünür. Pasaj oturumdan çıkmadan açılıp okunur; **Kaynakta aç** okuyucuyu o pasajda (`?chunk=`), **Öğretmene sor** kaynağın sohbetini hazır bir soruyla açar. Soru gönderilmez, yazma kutusunda bekler (`stores/tutor-question.ts`, yalnız bellekte). Modelin yazdığı `#3` gibi parça numaraları kayıttan önce gerçek parça kimliğine çevrilir (`lib/study/chunk-ref.ts`). Kaynak sonradan yeniden bölündüyse numaraya güvenilmez; bölümün başı ya da yalnız kaynak gösterilir.

**Boşluk doldurma kartları** (`lib/cloze`, `ClozeEditor`, `ClozeSentence`): metin `{{c1::kelime::ipucu}}` biçiminde saklanır ve her numara ayrı bir karttır. Kartlar `flashcards.cloze` alanındaki `groupId` ile aynı cümleye bağlıdır; cümleyi düzenlemek hepsini birlikte günceller ve kalan kartların tekrar geçmişini korur. Aynı cümlenin kartları oturumda art arda gelmez (`lib/srs/siblings.ts`). AI ile üretimde soru-cevap, boşluk doldurma veya karışık seçilir.

**Kart metni** (`CardText`, `lib/cloze/card-markdown.ts`): kalın, italik, kod, tablo, web bağlantısı ve `$…$` / `$$…$$` formülleri biçimlenir. Satır başındaki `#`, `1.`, `-` ile tek `$`, `_` ve `<` gibi işaretler yazıldığı gibi kalır; eski düz metin kartların anlamı değişmez.

**Anki** (`lib/anki`, `components/anki`, `lib/db/anki-import.ts`): `.apkg`, `.colpkg`, `.txt`, `.csv` ve `.tsv` dosyasından deste seçerek kart alınır; istenirse tekrar ilerlemesi de gelir. Aynı dosya yeniden alınınca kartlar çoğalmaz. Kartlar `.apkg` veya metin olarak dışa aktarılır. Okuma Web Worker içinde, `sql.js`, `fflate` ve `fzstd` ile cihazda yapılır. Görsel ve ses alınmaz; yerlerine işaret konur ve sonuçta sayısı söylenir.

## Quiz (`/w/[id]/quiz`)

Kaynaktan çoktan seçmeli (`mcq`), açık uçlu (`open`) veya karışık (`mixed`) oturum üretir; açık uçlu cevapları AI değerlendirir. `SessionReportModal` oturum raporu, `GenerateBatchModal` kart üretimi. Modüller: `quiz-gen`, `quiz-eval`, `translate`, `content-language`. Binding'ler: `chat` (üretim), `summary` (değerlendirme). Not klasöründen üretilen quiz `?session=<id>` ile doğrudan açılır, geçmişte klasör yoluyla listelenir. Yanıt kontrol edilince ve sonuç ekranında sorunun dayandığı pasaj veya not görünür (Kartlar bölümündeki **Kaynağa dönüş**); yanlış yanıtta **Hatamı açıkla** soruyu, yanıtı ve doğru cevabı kaynağın sohbetine taslak olarak taşır. Sonuç ekranında yanlış cevaplanan sorular tek tek ya da topluca karta çevrilir; AI çağrısı yapılmaz (`lib/quiz/cards.ts`, `makeQuizCards`). Tablolar: `quizSessions`, `chunks`, `sources`, `flashcards`.

## Zihin haritası (`/w/[id]/map`)

Konsept grafı: `MindMapCanvas`, `ConceptInspector`. Okur: `concepts`, `conceptEdges`. Konseptler Ayarlar'daki `ExtractConceptsModal` ile çıkarılır (`lib/ai/concept-extraction`, `summary`); sayfanın kendisi AI çağırmaz.

## Araştırma (`/w/[id]/research`)

Web araması sonuçları başlık, URL ve özet üzerinden filtrelenir. Seçim filtre değişince korunur. Kaynaklar tek tek veya toplu eklenebilir ve daha önce eklenen sonuçlar doğrudan okuyucuda açılır. `lib/research/ingest` kaynak ve parçalarını tek işlemde kaydeder. Karşılaştırma, arama sonuçlarının başlık ve özetlerine dayanır. Üretimde kullanılan sonuçlara bağlı kalır ve not olarak kaydedilebilir. Arama sağlayıcıları `lib/research/search/`, içerik sağlayıcıları `lib/research/providers/` altında. Model ayarları karşılaştırma için `chat`, içerik çıkarımı için `researchProvider`.

## Ders planı / Study plan

- `/w/[id]/study`: kaynaklardan ders planı (`StudyPlanView`). Plan AI ile (`curriculum-generation`, maliyet önce gösterilir) ya da ücretsiz hızlı plan olarak hazırlanır. Taslakta dersler yeniden adlandırılır, sıralanır, çıkarılır; kabul edilince ilerleme izlenir. Plan silinince dersler ve boş taslak notlar gider; kullanıcının ya da AI'ın yazdığı ders notları ve günlük girişleri kalır (`lib/db/study.ts`).
- `/w/[id]/study/[lessonId]`: müfredat dersinin notu. `MarkdownPreview`, `RegenerateLessonModal` (`lesson-note-generation`, `summary`), dışa aktarma (`lib/study/export`). Okur: `curriculumItems`, `lessonNotes`, `chunks`, `studyJournalEntries`.
- `/w/[id]/study/journal`: çalışma günlüğü; giriş listesi, silme, dışa aktarma. Girişler okuyucudaki `SaveJournalEntryModal` ile kaydedilir (`study-journal-generation`, `quick`). Tablolar: `studyJournalEntries`, `lessonNotes`.

## Ses özeti (`/w/[id]/audio`)

Çalışma alanının kayıtlı podcast’lerini listeler. Ses özeti veya çalışma alanı ana sayfasındaki `GenerateScriptModal`, iki sunuculu bir betik üretir (`podcast-generation`, `chat`) ve `/w/[id]/audio/[podcastId]` oynatıcısına yönlendirir. Sentez `lib/podcast/synthesize`; adaptörler `lib/podcast/adapters/` (Piper, Web Speech, deneysel yerel). `CompatibilityChip`, `InstallModelModal`. Tablolar: `podcasts`, `podcastBlobs`.

## Yol haritası (`/w/[id]/roadmap`, `/roadmap/[roadmapId]`)

- Liste ve oluşturma sihirbazı `RoadmapCard` ve `RoadmapWizardModal` bileşenlerini kullanır. İlk adımlar ve yol haritası birlikte kaydedilir.
- Detay sayfasında önkoşullara göre sıradaki adım önerilir. Adım listesi ile `RoadmapCanvas` grafiği aynı ilerlemeyi gösterir. `NodeInspector` bağlı notu veya kart destesini doğrudan açar. Alt adımlar yol haritasının modeliyle, ders `summary` ve kartlar `flashcardGen` modeliyle üretilir.

## Makale analizi (`/w/[id]/analysis`, `/analysis/[analysisId]`)

Kayıtlı PDF, arXiv veya DOCX kaynağından ya da yeni PDF yükleyerek analiz başlatılır. Kısa makaleler doğrudan yazım modeliyle işlenir. Uzun makalelerde bölüm özetleri önce çıkarılır. Yazım kesilirse kaydedilmiş bölümler taslak olarak saklanır. Alıntı eşleşmeleri `lib/article-analysis/citation-verify` ile denetlenir.

- Liste: `AnalysisCard`, durum ve başlık filtresi, `AnalysisGenerateModal` (kaynak seçimi/PDF yükleme, ilerleme ve maliyet tahmini).
- Detay: `ArticleBriefView` bölüm gezintisi, kaynak pasajlarına doğrudan geçiş ve analize özgü okuma asistanı sunar. Önceki biçim `AnalysisDetailView` ile okunur. Kaydedilmiş taslaklar PDF’ye aktarılabilir (`lib/article-analysis/pdf-export`).
- Binding'ler: `analysisExtract` (Map), `analysisSynthesize` (Reduce + final), `analysisCritique` (eleştirmen). Tablo: `articleAnalyses`.
- Karşılaştırma: tamamlanmış 2-4 analiz seçilip yan yana tablo, çelişkiler ve sentez üretilir (`components/cross-analysis/`, `lib/ai/runners/cross-analysis-runner.ts`, `lib/ai/cross-analysis.ts`). Tablo model çağrılmadan kurulur; yarım kalan bölüm tek başına yeniden denenebilir. Aynı sayfada `?compare=<id>` ile açılır. Binding'ler: `analysisCritique`, `analysisSynthesize`. Tablo: `crossAnalyses`.

## Ortak özellikler

- **Komut paleti:** `CommandPalette` (`palette/`), Ctrl/Cmd+K. Arama `lib/db/fts.ts`: çalışma alanı, kaynak, vurgu, kart, parça, not.
- **Kısayollar:** `?` yardım penceresini açar (`ShortcutsHelpModal`); Esc kapatır ve sohbeti durdurur; sohbette Ctrl/Cmd+Enter gönderir; kartlarda 1-4, Boşluk, E.
- **Temalar:** 10 tema (white, github-light, sepia, dark, github, dracula, monokai, nord, catppuccin, tokyo-night); yoğunluk compact/normal/comfy; `ThemeToggle`, `TweaksPanel`, sistemi takip seçeneği. Ayrıntı [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md).
- **i18n:** TR/EN, `messages/{tr,en}.json`, `useLocalePick`; AI çıktı dili `AILocaleSection` ile ayrıca seçilir.
- **Kaynak içe aktarma:** PDF (pdf.js worker), DOCX (mammoth), PPTX ve EPUB (`document-worker`), Markdown/TXT, URL, DOI, arXiv, YouTube transkripti (`lib/ingest/`, `lib/research/ingest`). Parçalama `lib/ingest/chunker.ts`, ardından gömme.
- **Yeniden parçalama / gömme:** `RechunkSection` (`lib/ingest/rechunk`); `ReembedModal` ve kaynak başına yeniden gömme (`lib/ingest/reembed`).
- **Klasör senkronu:** notlar ve `.md` klasörü (yukarıda, Notlar); `WorkspaceVaultMount` çalışma alanı açıkken çalıştırır.
- **Otomatik yedek (yalnız masaüstü):** `AutoBackupMount` seçilen klasöre günlük, haftalık veya aylık yedek yazar (`lib/backup/auto-backup*.ts`). Yeni dosya geri okunup denetlenmeden eskisi silinmez; yalnız uygulamanın yazdığı `tme-auto-*.tmebak` dosyaları silinir. Yeni yedek eskilerin yarısından küçükse (veri kaybı olabilir) dolu yedeklerin en yenisi ayrıca saklanır ve ayarlarda belirtilir. İçerik elle alınan yedekle aynıdır.
- **Yedek:** `BackupSection`, `lib/backup/export.ts` / `import.ts` (JSON; ikili blob'lar, klasör senkronu bağlantıları ve diskteki dosyalar hariç).
- **Kaynak sürükle-bırak sıralama:** özet sayfasında, bkz. `/w/[id]`.
- **Yarım kalan işler:** uygulama kapanınca yarıda kalan içe aktarma, gömme, podcast ve analiz işleri açılışta başarısız işaretlenir ve yeniden denenebilir (`StaleWorkMount`).
- **Masaüstü kabuğu:** tek örnek, tray, derin bağlantı, `.md` dosyası açma, menü, güncelleme denetimi (`components/mounts/`).
