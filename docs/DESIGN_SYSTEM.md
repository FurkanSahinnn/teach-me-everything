# Design System

The token system and UI primitives of Teach Me Everything. The single source of truth for tokens is `src/app/globals.css`. For where the pages that use it live, see [FEATURES.md](FEATURES.md); for the component layout, see [CODEMAPS/frontend.md](CODEMAPS/frontend.md).

## Rules

- **Tokens first.** A new color, font, radius, shadow or spacing value is added as a token in `globals.css` (`@theme`, and every theme block if it varies by theme) and documented here before any component uses it. No raw hex values or ad hoc font stacks in components.
- **No `dark:` prefix.** Themes switch through CSS variables under `data-theme`, so a token-based class (`bg-paper`, `text-ink`) is already correct in every theme. Tailwind's `dark:` variant follows `prefers-color-scheme`, not `data-theme`, and does not match the app's themes. `src/app/design-tokens.test.ts` fails on a `dark:` prefix, an unknown token class or an undeclared CSS variable.
- **Primitives before one-offs.** Use `src/components/ui/*` and the icon barrel before writing new markup.
- Every UI string goes through i18n (TR + EN), see `messages/{tr,en}.json`.

## Tailwind v4 setup

`globals.css` starts with `@import "tailwindcss"` and the KaTeX stylesheet, then declares an `@theme` block. Tokens named `--color-*`, `--radius-*`, `--shadow-*`, `--font-*`, `--ease-*`, `--duration-*` become Tailwind utilities (`bg-paper-2`, `text-ink-3`, `border-rule`, `rounded-[var(--radius-sm)]`, `shadow-[var(--shadow-soft)]`). Custom utilities are declared with `@utility`: `paper-grid`, `no-scrollbar`, `eyebrow`, `page-container`, `page-title`, `grain`.

## Color tokens

The `white` theme supplies the `:root` fallback. Check the theme selectors after `@theme` for the rendered values.

| Group | Tokens | White values |
|---|---|---|
| Surface (`paper`) | `paper`, `paper-2`, `paper-3`, `paper-4` | `#FDFDFC`, `#F6F5F2`, `#ECEAE4`, `#E2DFD7` |
| Border (`rule`) | `rule`, `rule-soft`, `rule-strong` | `#DCD9D0`, `#E8E5DD`, `#C4C0B5` |
| Text (`ink`) | `ink`, `ink-2` ... `ink-5` | `#111110`, `#2A2927`, `#575550`, `#84817A`, `#B2AEA6` |
| Accent | `accent`, `accent-hot`, `accent-soft`, `accent-wash`, `accent-ink` | `#C06221`, `#A85116`, `#E9C5A3`, `#FBF0E4`, `#6B330C` |
| Filled controls | `action`, `on-action` | `accent-hot`, `paper`. GitHub Dark, Nord and Monokai use `accent` as the fill. |
| Tags | `moss`, `plum`, `slate` | `#4E5E3E`, `#6B3A5E`, `#3C4A58` (not redefined per theme) |
| Semantic | `ok`, `warn`, `err` | `#2E7D32`, `#B4690E`, `#C62828` |
| Chart series | `series-1` (Codex), `series-2` (Claude) | `#2a78d6`, `#eb6834`; sepia `#2a78d6`/`#c4501f`; dark and github `#3987e5`/`#d95926` |

Chart series colors identify a provider wherever it appears (usage chart, limit meters, breakdown dots); they never encode rank and are never reused for status. Each theme's pair was checked with the dataviz palette validator against that theme's `paper-2` surface (lightness band, chroma, CVD and normal-vision separation, 3:1 contrast). Text next to a series mark stays in ink tokens. Parts of one total (token types) use the neutral `ink-5 … ink` steps instead of series hues.

Usage convention: `paper` is the page, `paper-2` sidebars and sunken areas, `paper-3`/`paper-4` hover and pressed; `ink` is body text, `ink-3` secondary, `ink-4`/`ink-5` tertiary and disabled; `accent-wash` plus `accent-ink` is the highlighted/selected surface; `accent-hot` is the filled call-to-action.

## Themes

The `Theme` type lives in `src/stores/prefs.ts`. Both the compact theme switcher and the Appearance page read `THEME_OPTIONS` in `PreferenceRows.tsx`. Theme previews apply `data-theme` to their own containers so the same color tokens paint previews and full pages.

| Theme | Display name | Paper | Ink | Accent | Scheme |
|---|---|---|---|---|---|
| `white` | Ivory | `#FDFDFC` | `#111110` | `#C06221` | light |
| `github-light` | GitHub Light | `#FFFFFF` | `#1F2328` | `#0969DA` | light |
| `sepia` | Sepia | `#F5ECD8` | `#26190B` | `#A64B17` | light |
| `dark` | Obsidian Dark | `#101216` | `#F1F3F7` | `#E59947` | dark |
| `github` | GitHub Dark | `#0D1117` | `#E6EDF3` | `#58A6FF` | dark |
| `dracula` | Dracula | `#282A36` | `#F8F8F2` | `#BD93F9` | dark |
| `monokai` | Monokai Pro | `#2D2A2E` | `#FCFCFA` | `#FFD866` | dark |
| `nord` | Nord | `#2E3440` | `#ECEFF4` | `#88C0D0` | dark |
| `catppuccin` | Catppuccin Mocha | `#1E1E2E` | `#CDD6F4` | `#CBA6F7` | dark |
| `tokyo-night` | Tokyo Night | `#1A1B26` | `#C0CAF5` | `#7AA2F7` | dark |

`usePrefs` mirrors `theme`, `density` and `headingFont` to `data-theme`, `data-density` and `data-heading-font` on `<html>`. Keep `themeInitScript` in `src/lib/utils/theme-script.ts` in sync for the first paint. The default is `dark`. Following the system switches between `dark` and `white`.

### Density

`data-density` = `compact` | `normal` | `comfy` redefines `--space`, `--pad-x`, `--pad-y`, `--row-sm`/`--row`/`--row-lg` and the type scale `--type-xs` ... `--type-xl`.

| Token | compact | normal | comfy |
|---|---|---|---|
| `--space` | 6px | 8px | 12px |
| `--pad-x` / `--pad-y` | 10 / 6px | 14 / 9px | 18 / 12px |
| `--row-sm` / `--row` / `--row-lg` | 24 / 30 / 36px | 28 / 36 / 44px | 32 / 42 / 50px |
| `--type-xs` ... `--type-xl` | 11, 12, 13, 14, 16px | 12, 13, 14, 15, 17px | 13, 14, 15, 17, 19px |

`body` uses `--type-base` for its font size and 1.5 line height.

## Typography

System fonts keep the app usable offline. The families in `globals.css` start with Segoe UI for `font-sans`, Charter for `font-serif` and Cascadia Code for `font-mono`. Use `page-title` for page headings. Selecting sans-serif in Appearance overrides heading typography independently of reading text and code.

## Shell and settings

`AppShell` provides the workspace sidebar, responsive drawer, search and quick notes. Settings supplies its own sidebar through the same slot. Define sections and bilingual search terms in `src/components/settings/layout/settings-nav.ts`. Both the settings menu and the command palette use these entries.

Compose pages from `SettingsPage`, `SettingsSection`, `SettingsGroup` and `SettingsRow`. Use the named `settings` and `row` containers for responsive controls so the layout follows the space available after navigation. Provide a matching accessible name for each control. Check narrow widths, keyboard navigation and persistence across a reload.

## Radius, motion, layout

- Radius: `--radius-xs` 6px, `--radius-sm` 10px, `--radius` and `--radius-md` 12px (central), `--radius-lg` 16px, `--radius-xl` 24px, `--radius-2xl` 32px.
- Motion: `--ease-out` `cubic-bezier(0.2, 0.6, 0.2, 1)`, `--ease-spring` `cubic-bezier(0.34, 1.56, 0.64, 1)`; `--duration-fast` 120ms, `--duration-normal` 180ms, `--duration-slow` 280ms. A `prefers-reduced-motion` rule collapses animation and transition durations globally.
- `page-container`: max width 1180px, centered; padding 20/16px, widening at 640px and 1024px.
- Scrollbars: thin, themed with `rule` / `rule-strong`; `scroll-paper` class for custom scroll areas.

## UI primitives (`src/components/ui/`)

| Component | Props worth knowing |
|---|---|
| `Button` | `variant`: `default` (default), `primary`, `accent`, `ghost`, `danger`. `size`: `sm`, `md` (default), `lg`, `icon-sm`, `icon-md`, `icon-lg`. `loading`. |
| `Card` | `variant`: `default`, `sunken`, `floating`, `ghost`, `accent`. Padding scale: `none`, `sm`, `md`, `lg`, `xl`. |
| `Chip` | `variant`: `default`, `accent`, `muted`, `ok`, `warn`, `err`. `size`: `sm`, `md`. |
| `Input` | `variant`: `default` or `mono`; `invalid`. |
| `GrowingTextarea` | As tall as its text, up to its `max-height`; then it scrolls. Used by the chat composers. |
| `Modal` | `open`, `onClose`, `title`, `description`, `footer`, `size`: `sm`, `md`, `lg`, `xl`, `full`; `closeOnBackdrop`, `closeOnEsc`, `initialFocusRef`. |
| `ConfirmDeleteModal` | Destructive confirm built on `Modal` and `Button variant="danger"`. |
| `ConfirmModal` | Replacement for `window.confirm` (asynchronous in the desktop shell): `open`, `onClose`, `onConfirm`, `title`, `description`, `confirmLabel`, `cancelLabel`. |
| `SegmentedControl<T>` | Generic option list; `size`: `sm`, `md`; `tone`: `default`, `inverted`. |
| `Switch` | `size`: `sm`, `md`. |
| `Toast` | `ToastProvider` (mounted in `layout.tsx`) and `useToast()`; `variant`: `info`, `success`, `warn`, `error`; errors and warnings use `role="alert"`. |
| `EmptyState` | `icon`, `title`, `description`, optional `action` (`label` plus `onClick` or `href`). |
| `Skeleton` | `variant`: `text`, `rect`, `circle`; `lines` for multi-line text. |
| `Kbd` | Keyboard key cap (mono, `rule` border). |
| `ThemeToggle` | `size`: `sm`, `md`. |

Compose class names with `cn` from `@/lib/utils/cn`. Primitives take `className` for layout tweaks, not for recoloring.

## Icons

Icons come from `lucide-react`, re-exported through the barrel `src/components/icons/index.ts` (grouped by purpose: navigation, actions, and so on). Add a new icon to the barrel first and import it from `@/components/icons`. Some existing files (for example `ThemeToggle`, `src/lib/fixtures/navigation.ts`) still import `lucide-react` directly. Sizes are set with `h-*/w-*` classes (commonly `h-3.5 w-3.5` to `h-4 w-4`); decorative icons carry `aria-hidden`.

## Markdown and prose

Rendered by `MarkdownPreview` (`src/components/markdown/MarkdownPreview.tsx`) under the `.markdown-preview` class; chat uses `.chat-bubble-markdown` for KaTeX display math. All rules are in `globals.css`.

- Block styles: headings `h1`-`h6`, `p`, `strong`, `a`, `ul`/`ol`/`li`, `blockquote`, `hr`, `table`/`thead`/`th`/`td`, `mark`, footnotes (`.footnote-ref`, `.footnote-label`, `p.footnote-def`), task lists (`li.task-list-item`, `.task-list-checkbox`).
- Code: `pre.markdown-code-block`, `code.markdown-inline-code`, highlight.js token classes `.hljs-*`. Code colors come from `--md-code-*` and `--md-inline-code-bg` variables: a light GitHub skin by default, and the dark GitHub skin under `dark`, `sepia` and `github` themes.
- Callouts: `blockquote.callout` with `.callout-title`, and type modifiers `callout-warning`, `callout-caution`, `callout-danger`, `callout-bug`, `callout-failure`, `callout-error`, and `callout-tip`, `callout-hint`, `callout-success`, `callout-check`, `callout-done`. Default callouts use `accent` and `accent-wash`.
- Wikilinks: `a.wikilink` and `.wikilink-embed`.
- Coloured text (notes): `.md-color` and `mark.md-bg` carry an inline colour that passed the strict validator in `src/lib/notes/inline-html-tags.ts`; `.md-align-*` aligns a whole paragraph. `==mark==` and the editor's highlight share `--tme-highlight-bg` (derived from `warn`).
- Code Styler blocks: `.md-codeblock` with `.md-codeblock-header`, `-lang`, `-title`, `md-code-line` and highlighted lines, all on the `--md-code-*` palette.
- Math: KaTeX (`.katex`, `.katex-display`).
- PDF text layer: `.textLayer` rules for `PdfViewer` selection and highlighting.
- Citation chips: `CitationChip` and `WebCitationChip` (`src/components/notebook/`) are components styled with token utilities (no dedicated CSS class). `.citation-pulse` (keyframes `citation-pulse`, 1.2s, `accent-wash`) briefly highlights the target chunk after a chip jumps to it in the reader.

## Notes editor

The CodeMirror editor is themed in JS (`EditorView.theme` in `src/lib/notes/cm6-extensions.ts` and each live-preview module) and only references tokens; `.tme-note-editor` receives the same `--md-code-*` variables as `.markdown-preview`, so code looks identical in live preview and reading view. Token colours come from `src/lib/notes/live-preview/highlight-style.ts`, never CodeMirror's `defaultHighlightStyle` (light-only, underlines headings).

User colour palettes (`DEFAULT_TEXT_COLORS`, `DEFAULT_BACKGROUND_COLORS` in `src/lib/notes/editor-prefs.ts`) are content, not UI tokens: they are written into the user's markdown and must stay legible on all themes, so text colours are mid-tones and background colours carry ~35% alpha.

## Adding to the system

1. Add the token to `@theme`; if it differs by theme, add it to all theme blocks and check contrast in each.
2. Document it in this file.
3. Use the token-based utility in the component. Add a variant to the relevant primitive rather than restyling it at the call site.
