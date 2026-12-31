import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
  DEFAULT_MODEL_PICKER_PREFERENCES,
  MODEL_PICKER_PREFS_STORAGE_KEY,
  resetModelPickerPreferences,
  setModelPickerFlattenLegacy,
  setModelPickerLayout,
  useModelPickerPreferencesStore,
} from "./modelPickerPreferences";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

const originalWindow = globalThis.window;

beforeEach(() => {
  const storage = createMemoryStorage();
  if (typeof globalThis.window === "undefined") {
    vi.stubGlobal("window", { localStorage: storage });
  } else {
    Object.defineProperty(globalThis.window, "localStorage", {
      configurable: true,
      value: storage,
    });
  }
  resetModelPickerPreferences();
});

afterEach(() => {
  if (originalWindow === undefined) {
    vi.unstubAllGlobals();
  }
});

describe("modelPickerPreferences", () => {
  it("defaults to bottom layout and flattened legacy models", () => {
    expect(useModelPickerPreferencesStore.getState()).toEqual(DEFAULT_MODEL_PICKER_PREFERENCES);
  });

  it("persists layout and flattenLegacyModels changes to localStorage", () => {
    setModelPickerLayout("side");
    setModelPickerFlattenLegacy(false);

    expect(useModelPickerPreferencesStore.getState()).toEqual({
      layout: "side",
      flattenLegacyModels: false,
    });
    expect(JSON.parse(window.localStorage.getItem(MODEL_PICKER_PREFS_STORAGE_KEY) ?? "{}")).toEqual(
      {
        layout: "side",
        flattenLegacyModels: false,
      },
    );

    resetModelPickerPreferences();
    expect(useModelPickerPreferencesStore.getState()).toEqual(DEFAULT_MODEL_PICKER_PREFERENCES);
  });
});
