import "@openkakutou/web-ui-kit/tokens.css";
import "@openkakutou/web-ui-kit";
import "./style.css";
import { initAppI18n } from "./i18n/i18n.ts";
import type { StageFolderInputOptions } from "./input/stage-file-input.ts";
import { renderLaunchScreen } from "./shell/launch-screen.ts";
import { startTheme } from "./shell/theme.ts";
import { renderWorkspaceShell } from "./shell/workspace-shell.ts";
import { appVersion } from "./version.ts";
import { prepareStageModule } from "./wasm/stage-module.ts";

export interface RenderAppOptions {
  /** Forwarded to the file input's and the preview's WASM bridge calls; injectable for testing. */
  bridgeOptions?: StageFolderInputOptions["bridgeOptions"];
}

/**
 * Builds the app into `root`: the launch screen, which the workspace shell
 * (toolbar and sections) replaces once the first stage has loaded.
 */
export function renderApp(
  root: HTMLElement,
  version: string,
  options: RenderAppOptions = {},
): void {
  root.replaceChildren();
  renderLaunchScreen(root, {
    bridgeOptions: options.bridgeOptions,
    onLoaded: (loaded) => {
      renderWorkspaceShell(root, version, loaded, {
        bridgeOptions: options.bridgeOptions,
      });
    },
  });
}

async function mount(): Promise<void> {
  startTheme();
  await initAppI18n();
  const app = document.querySelector<HTMLDivElement>("#app");
  if (app) {
    renderApp(app, appVersion);
    // The module is ready by the time a folder is chosen; a failure is said
    // then, by the load that needs it.
    prepareStageModule().catch(() => {});
  }
}

if (document.readyState === "complete") {
  void mount();
} else {
  window.addEventListener("load", () => void mount(), { once: true });
}
