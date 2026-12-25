import { afterEach, describe, expect, it, vi } from "vitest";
import { initAppI18n } from "../i18n/i18n.ts";
import type { BGElement } from "../wasm/types.ts";
import { type LayerListOptions, buildLayerList } from "./layer-list.ts";
import { INITIAL_VISIBILITY, toggleHidden } from "./layer-visibility.ts";

// The kit's components, so that a row and a button have their inner button.
import "@openkakutou/web-ui-kit";

function element(layerNo: number, startX: number): BGElement {
  return {
    name: String(layerNo),
    type: "normal",
    layerNo,
    startX,
    startY: 0,
  } as unknown as BGElement;
}

function build(overrides: Partial<LayerListOptions> = {}) {
  const options: LayerListOptions = {
    elements: [element(0, 0), element(0, 100), element(1, 200)],
    statusLabelOf: () => "",
    onSelect: vi.fn(),
    onToggleHidden: vi.fn(),
    onToggleAlone: vi.fn(),
    ...overrides,
  };
  const list = buildLayerList(options);
  document.body.appendChild(list.element);
  return { list, options };
}

const items = (root: HTMLElement) => [
  ...root.querySelectorAll<HTMLElement>(".background-preview__item"),
];
const rowOf = (item: HTMLElement) =>
  item.querySelector("wuik-list-row") as HTMLElement;
const buttonsOf = (item: HTMLElement) => [
  ...item.querySelectorAll<HTMLElement>("wuik-button"),
];
const innerTabIndex = (host: HTMLElement) =>
  (host.shadowRoot?.querySelector("button") as HTMLButtonElement).tabIndex;
const stops = (root: HTMLElement) =>
  items(root).map((item) => [
    innerTabIndex(rowOf(item)),
    ...buttonsOf(item).map(innerTabIndex),
  ]);

describe("the source of a layer", () => {
  afterEach(async () => {
    document.body.innerHTML = "";
    await (await initAppI18n()).changeLanguage("en");
  });

  it("has no action when the list is not given a way to show it", () => {
    const { list } = build();

    expect(buttonsOf(items(list.element)[0] as HTMLElement)).toHaveLength(2);
  });

  it("is one more action of each 2D layer, named for its layer, that asks for that layer", () => {
    const onSeeSource = vi.fn();
    const { list } = build({ onSeeSource });

    const buttons = buttonsOf(items(list.element)[1] as HTMLElement);
    const source = buttons[2] as HTMLElement;
    source.click();

    expect(source.textContent).toBe("See the source");
    expect(source.getAttribute("aria-label")).toBe(
      "See the source of 0 · normal · layer 0 · (100, 0)",
    );
    expect(onSeeSource).toHaveBeenCalledWith(1);
  });

  it("is not offered for the 3D model, which no .def line describes", () => {
    const { list } = build({ hasModel: true, onSeeSource: vi.fn() });

    expect(buttonsOf(items(list.element)[0] as HTMLElement)).toHaveLength(2);
  });

  it("is named in French after a change of language", async () => {
    const { list } = build({ onSeeSource: vi.fn() });

    await (await initAppI18n()).changeLanguage("fr");
    list.retranslate();

    const source = buttonsOf(items(list.element)[0] as HTMLElement)[2];
    expect(source?.textContent).toBe("Voir la source");
  });
});

describe("a layer chosen on the stage", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("has its row selected and brought in sight, and none is once nothing is chosen", () => {
    const { list } = build({
      factsOf: () => document.createElement("dl"),
    });
    const item = items(list.element)[2] as HTMLElement;
    item.scrollIntoView = vi.fn();

    list.setSelected(2);
    expect(item.scrollIntoView).not.toHaveBeenCalled();
    list.setSelected(2, true);

    expect(item.scrollIntoView).toHaveBeenCalledOnce();
    expect(rowOf(item).hasAttribute("selected")).toBe(true);
    expect(list.element.querySelectorAll("dl")).toHaveLength(1);

    list.setSelected(null, true);
    expect(list.element.querySelector("[selected]")).toBeNull();
    expect(list.element.querySelector("dl")).toBeNull();
  });
});

describe("the Layers list", () => {
  afterEach(async () => {
    document.body.innerHTML = "";
    await (await initAppI18n()).changeLanguage("en");
  });

  describe("the names of the actions", () => {
    it("say which layer Hide and Show alone are for", () => {
      const { list } = build();
      const [hide, alone] = buttonsOf(items(list.element)[1] as HTMLElement);
      expect(hide?.textContent).toBe("Hide");
      expect(hide?.getAttribute("aria-label")).toBe(
        "Hide 0 · normal · layer 0 · (100, 0)",
      );
      expect(alone?.textContent).toBe("Show alone");
      expect(alone?.getAttribute("aria-label")).toBe(
        "Show 0 · normal · layer 0 · (100, 0) alone",
      );
    });

    it("say Show for a layer that is hidden, and keep the visible text first in the name", () => {
      const { list } = build();
      list.showVisibility(toggleHidden(INITIAL_VISIBILITY, 2));
      const [hide] = buttonsOf(items(list.element)[2] as HTMLElement);
      expect(hide?.textContent).toBe("Show");
      expect(hide?.getAttribute("aria-label")).toBe(
        "Show 1 · normal · layer 1 · (200, 0)",
      );
    });

    it("name the 3D model", () => {
      const { list } = build({ hasModel: true });
      const [hide] = buttonsOf(items(list.element)[0] as HTMLElement);
      expect(hide?.getAttribute("aria-label")).toBe("Hide 3D model");
    });

    it("follow the language", async () => {
      const { list } = build();
      await (await initAppI18n()).changeLanguage("fr");
      list.retranslate();
      const [hide, alone] = buttonsOf(items(list.element)[0] as HTMLElement);
      expect(hide?.getAttribute("aria-label")).toBe(
        "Masquer 0 · normal · calque 0 · (0, 0)",
      );
      expect(alone?.getAttribute("aria-label")).toBe(
        "Montrer seul 0 · normal · calque 0 · (0, 0)",
      );
    });
  });

  describe("the Tab key", () => {
    it("stops once on the rows and once on each action of the row that is current, not on every row's buttons", () => {
      const { list } = build();
      expect(stops(list.element)).toEqual([
        [0, 0, 0],
        [-1, -1, -1],
        [-1, -1, -1],
      ]);
    });

    it("follows the selected layer", async () => {
      const { list } = build();
      list.setSelected(2);
      await Promise.resolve();
      expect(stops(list.element)).toEqual([
        [-1, -1, -1],
        [-1, -1, -1],
        [0, 0, 0],
      ]);
    });

    it("follows the row the focus is on, and leaves the actions where they are when it moves to the row's own action", () => {
      const { list } = build();
      const [, second] = items(list.element) as HTMLElement[];
      (
        rowOf(second as HTMLElement).shadowRoot?.querySelector(
          "button",
        ) as HTMLButtonElement
      ).focus();
      expect(stops(list.element)).toEqual([
        [-1, -1, -1],
        [0, 0, 0],
        [-1, -1, -1],
      ]);
      const [hide] = buttonsOf(second as HTMLElement);
      (hide?.shadowRoot?.querySelector("button") as HTMLButtonElement).focus();
      expect(stops(list.element)[1]).toEqual([0, 0, 0]);
    });

    it("moves between the rows with the arrow keys, the focus never leaving the list", () => {
      const { list } = build();
      const first = rowOf(items(list.element)[0] as HTMLElement);
      const inner = first.shadowRoot?.querySelector("button") as HTMLElement;
      inner.focus();
      inner.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowDown",
          bubbles: true,
          composed: true,
        }),
      );
      const second = rowOf(items(list.element)[1] as HTMLElement);
      expect(second.shadowRoot?.activeElement).toBe(
        second.shadowRoot?.querySelector("button"),
      );
      expect(stops(list.element)[1]).toEqual([0, 0, 0]);
    });
  });

  it("still reports a click on a row, and on each action, for its own layer", () => {
    const { list, options } = build();
    const [, second] = items(list.element) as HTMLElement[];
    rowOf(second as HTMLElement).click();
    const [hide, alone] = buttonsOf(second as HTMLElement);
    hide?.click();
    alone?.click();
    expect(options.onSelect).toHaveBeenCalledWith(1);
    expect(options.onToggleHidden).toHaveBeenCalledWith(1);
    expect(options.onToggleAlone).toHaveBeenCalledWith(1);
  });

  it("tells the layers of one name apart by the id the controllers know them by", () => {
    const { list } = build({
      elements: [{ ...element(0, 0), id: 29 }, element(0, 0)],
    });

    expect(rowOf(items(list.element)[0] as HTMLElement).textContent).toBe(
      "0 · normal · layer 0 · (0, 0) · id 29",
    );
    expect(rowOf(items(list.element)[1] as HTMLElement).textContent).toBe(
      "0 · normal · layer 0 · (0, 0)",
    );
  });

  it("shows how the selected layer moves under its row, and under the next one chosen instead", () => {
    const { list } = build({
      factsOf: (index) => {
        const facts = document.createElement("div");
        facts.className = "facts";
        facts.textContent = `facts of ${index}`;
        return facts;
      },
    });
    const shown = () =>
      items(list.element).map(
        (item) => item.querySelector(".facts")?.textContent,
      );
    expect(shown()).toEqual([undefined, undefined, undefined]);

    list.setSelected(1);
    expect(shown()).toEqual([undefined, "facts of 1", undefined]);

    list.setSelected(2);
    expect(shown()).toEqual([undefined, undefined, "facts of 2"]);
  });
});
