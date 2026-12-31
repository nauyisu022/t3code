import { create } from "zustand";

export type ModelPickerLayout = "bottom" | "side";

export interface ModelPickerPreferences {
  readonly layout: ModelPickerLayout;
  readonly flattenLegacyModels: boolean;
}

export const MODEL_PICKER_PREFS_STORAGE_KEY = "t3code:model-picker-prefs:v1";

export const DEFAULT_MODEL_PICKER_PREFERENCES: ModelPickerPreferences = {
  layout: "bottom",
  flattenLegacyModels: true,
};

function readStoredPreferences(): ModelPickerPreferences {
  if (typeof window === "undefined") return DEFAULT_MODEL_PICKER_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(MODEL_PICKER_PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_MODEL_PICKER_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<ModelPickerPreferences> | null;
    if (!parsed || typeof parsed !== "object") return DEFAULT_MODEL_PICKER_PREFERENCES;
    return {
      layout: parsed.layout === "side" ? "side" : "bottom",
      flattenLegacyModels:
        typeof parsed.flattenLegacyModels === "boolean"
          ? parsed.flattenLegacyModels
          : DEFAULT_MODEL_PICKER_PREFERENCES.flattenLegacyModels,
    };
  } catch {
    return DEFAULT_MODEL_PICKER_PREFERENCES;
  }
}

function writeStoredPreferences(prefs: ModelPickerPreferences): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MODEL_PICKER_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or restricted-context write failures.
  }
}

export const useModelPickerPreferencesStore = create<ModelPickerPreferences>(() =>
  readStoredPreferences(),
);

export function useModelPickerPreferences(): ModelPickerPreferences {
  return useModelPickerPreferencesStore();
}

export function setModelPickerLayout(layout: ModelPickerLayout): void {
  const next: ModelPickerPreferences = {
    ...useModelPickerPreferencesStore.getState(),
    layout,
  };
  useModelPickerPreferencesStore.setState(next);
  writeStoredPreferences(next);
}

export function setModelPickerFlattenLegacy(flattenLegacyModels: boolean): void {
  const next: ModelPickerPreferences = {
    ...useModelPickerPreferencesStore.getState(),
    flattenLegacyModels,
  };
  useModelPickerPreferencesStore.setState(next);
  writeStoredPreferences(next);
}

export function resetModelPickerPreferences(): void {
  useModelPickerPreferencesStore.setState(DEFAULT_MODEL_PICKER_PREFERENCES);
  writeStoredPreferences(DEFAULT_MODEL_PICKER_PREFERENCES);
}
