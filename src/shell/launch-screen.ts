// The launch screen: the one genuinely sequential step, loading the first
// stage of the session. Full frame, no toolbar or section list (there is
// nothing to navigate to yet); keeps the theme switch and the language
// switcher, since a first-time user may not read the language the page opened
// in, nor want its theme.
import { getI18n, onLocaleChange, t } from "../i18n/i18n.ts";
import {
  type StageFileInputViewOptions,
  renderStageFileInput,
} from "../input/stage-file-input-view.ts";
import { APP_TITLE, SECTIONS } from "./sections.ts";
import { createThemeSwitch } from "./theme.ts";

/** Same "torn down at the top of every call" shape as every other screen's locale subscription. */
let currentUnsubscribeLocaleChange: (() => void) | undefined;

export interface LaunchScreenOptions {
  /** Called once the folder's stage has loaded. */
  onLoaded: StageFileInputViewOptions["onLoaded"];
  /** Forwarded to the file input's WASM bridge; injectable for testing. */
  bridgeOptions?: StageFileInputViewOptions["bridgeOptions"];
}

/** Renders the launch screen into `root`, replacing its previous content. */
export function renderLaunchScreen(
  root: HTMLElement,
  options: LaunchScreenOptions,
): void {
  currentUnsubscribeLocaleChange?.();
  currentUnsubscribeLocaleChange = undefined;
  root.replaceChildren();

  const frame = document.createElement("div");
  frame.className = "launch-screen";

  const localeSwitcher = document.createElement("wuik-locale-switcher");
  localeSwitcher.className = "launch-screen__locale";
  localeSwitcher.setAttribute("label", t("app.languageLabel", "Language"));
  localeSwitcher.i18n = getI18n();

  const card = document.createElement("div");
  card.className = "launch-screen__card";

  const header = document.createElement("header");
  const title = document.createElement("h1");
  title.className = "launch-screen__title";
  title.textContent = APP_TITLE;
  const intro = document.createElement("p");
  intro.className = "launch-screen__intro";
  const introText = (): string =>
    t(
      "launchScreen.intro",
      "See a MUGEN or Ikemen GO stage as a match shows it, move its camera, play its animations and inspect its layers.",
    );
  intro.textContent = introText();
  header.append(title, intro);

  const input = document.createElement("div");
  renderStageFileInput(input, {
    onLoaded: options.onLoaded,
    bridgeOptions: options.bridgeOptions,
  });

  const features = document.createElement("ul");
  features.className = "launch-screen__features";
  const featureItems = SECTIONS.map((section) => {
    const item = document.createElement("li");
    item.className = "launch-screen__feature";
    const name = document.createElement("strong");
    const text = document.createElement("span");
    item.append(name, text);
    features.appendChild(item);
    return { section, name, text };
  });
  const renderFeatures = (): void => {
    for (const { section, name, text } of featureItems) {
      name.textContent = t(section.labelKey, section.labelDefault);
      text.textContent = `: ${t(section.featureKey, section.featureDefault)}`;
    }
  };
  renderFeatures();

  card.append(header, input, features);
  const tools = document.createElement("div");
  tools.className = "launch-screen__tools";
  tools.append(createThemeSwitch(), localeSwitcher);
  frame.append(tools, card);
  root.appendChild(frame);

  currentUnsubscribeLocaleChange = onLocaleChange(() => {
    localeSwitcher.setAttribute("label", t("app.languageLabel", "Language"));
    intro.textContent = introText();
    renderFeatures();
  });
}
