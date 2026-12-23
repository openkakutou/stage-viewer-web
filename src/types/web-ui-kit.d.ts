// Ambient module declaration for `@openkakutou/web-ui-kit` (backlog item
// 018): the installed package ships no `.d.ts` of its own -- its
// `package.json` "exports" only points at the built JS/CSS, so a named
// import (`initI18n`) fails `tsc` with "implicitly has an 'any' type" even
// though it works fine at runtime and under Vitest. Declared here, scoped
// to only what this app actually imports by name, rather than a blanket
// `declare module "@openkakutou/web-ui-kit";` that would silently type
// everything else `any` too -- ported verbatim from the sibling
// `stage-viewer-web`/`lifebar-viewer-web`/`character-editor` repos' own
// identical file for the same gap. The real fix (the package shipping its
// own declarations) belongs in `web-ui-kit` itself.
//
// `I18nInstance` below is a small structural subset of `i18next`'s own
// `i18n` instance type, not an import of it: importing a type from
// "i18next" at the top of this file (even type-only, even unused) makes
// `tsc` silently fail to merge the `declare module` block below into the
// real `@openkakutou/web-ui-kit` import site in `src/i18n/i18n.ts` --
// confirmed by the sibling repos' own equivalent file via bisection, cause
// not otherwise diagnosed -- so this app avoids that combination entirely
// rather than depending on unconfirmed compiler behavior.
declare module "@openkakutou/web-ui-kit" {
  /** A key -> translated string catalog for one locale; values may nest
   * (looked up as `"a.b"`) -- i18next's own standard resource-bundle shape. */
  export type LocaleCatalogValue =
    | string
    | { [key: string]: LocaleCatalogValue };
  export type LocaleCatalog = Record<string, LocaleCatalogValue>;
  /** A locale code (`"en"`, `"fr"`, ...) -> catalog map. */
  export type LocaleCatalogs = Record<string, LocaleCatalog>;

  export interface InitI18nOptions {
    /** This app's own namespace -- must not be `"wuik"`, reserved for the kit's own catalog. */
    namespace: string;
    /** This app's own locale catalogs, keyed by locale code. */
    resources: LocaleCatalogs;
    storageKey?: string;
  }

  /** The subset of `i18next`'s own `i18n` instance surface this app
   * actually uses -- see the file-level note above for why this is a
   * structural interface rather than an import of `i18next`'s own type. */
  export interface I18nInstance {
    t(key: string, options?: Record<string, unknown>): string;
    changeLanguage(lng?: string): Promise<unknown>;
    on(event: "languageChanged", callback: () => void): void;
    off(event: "languageChanged", callback: () => void): void;
    readonly language: string;
    readonly resolvedLanguage: string | undefined;
    readonly isInitialized: boolean;
    readonly options: { resources?: Record<string, unknown> };
  }

  /** Creates and initializes a fresh i18next instance for this app. See `web-ui-kit`'s own `src/i18n/i18n.ts`. */
  export function initI18n(options: InitI18nOptions): Promise<I18nInstance>;
  /** The instance the last `initI18n` call produced, or `undefined` if no app in this page has called it yet. */
  export function getI18n(): I18nInstance | undefined;
  /** Subscribes to every locale change on whichever instance is active at the time of the change. Returns an unsubscribe function. */
  export function onLocaleChange(callback: () => void): () => void;

  /** `<wuik-locale-switcher>`'s element interface -- takes its instance
   * through a JS property, not an attribute. See `web-ui-kit`'s own
   * `src/i18n/locale-switcher.ts`. No `HTMLElementTagNameMap` entry is added
   * (unlike a real `.d.ts` might): this file is a plain ambient-module
   * script, not a module itself, and `declare global` augmentation requires
   * the latter. Callers cast `document.createElement("wuik-locale-switcher")`
   * to this type explicitly instead. */
  export class WuikLocaleSwitcherElement extends HTMLElement {
    i18n: I18nInstance | undefined;
  }

  /** `<wuik-file-drop-zone>` (kit 0.24): the methods and attribute this app drives. */
  export class WuikFileDropZoneElement extends HTMLElement {
    /** Clears the "selected" or error state, back to the empty zone. */
    reset(): void;
    /** Moves focus to the zone's own action. */
    focus(): void;
    /** Opens the file or folder chooser. */
    open(): void;
  }

  /** What `<wuik-tabs>` reports in a `wuik-tab-change` event (kit 0.24). */
  export interface TabChangeDetail {
    index: number;
    panel: HTMLElement;
    /** `"navigation"`: arrow keys, Home, End. `"activation"`: click, Enter, Space (also on the already selected tab). */
    trigger: "navigation" | "activation";
  }
}
