import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { AssistantCitation } from "@t3tools/contracts/assistantCitations";
import type { ScopedProjectRef, ScopedThreadRef } from "@t3tools/contracts/environment";
import { isMacPlatform } from "@t3tools/shared/keybindings";
import { create } from "zustand";

import { isElectron } from "./env";
import { readAppliedThemeCss, subscribeThemeCss } from "./themeCss";
import { trackPenPresses } from "./lib/pressPointer";

export interface ThreadPopout {
  readonly key: string;
  /** The window's name, which is how the desktop app finds it. */
  readonly name: string;
  readonly threadRef: ScopedThreadRef;
  readonly window: Window;
  /** Where React draws the chat. */
  readonly chat: HTMLElement;
  /** Where the chat's menus, popovers, tooltips and dialogs mount. */
  readonly popups: HTMLElement;
  /** The chat, which `openThreadPopout` loads before it lists the window. */
  readonly ChatView: typeof import("./components/ChatView").default;
  readonly stopMirroringStyles: () => void;
}

export interface PopoutProjectEntry {
  readonly projectKey: string;
  readonly displayName: string;
  readonly defaultProjectRef: ScopedProjectRef;
  readonly memberProjectRefs: ReadonlyArray<ScopedProjectRef>;
}

export interface ProjectPopout {
  readonly key: string;
  /** Stable id across reloads/restarts for persistence. */
  readonly persistedId: string;
  /** The window's name, which is how the desktop app finds it. */
  readonly name: string;
  /** Optional user-defined workspace name (double-click header to edit). */
  readonly customTitle?: string | null | undefined;
  /** Optional linked workspace preset id. */
  readonly presetId?: string | null | undefined;
  /** Projects freely assigned to this independent workspace window. */
  readonly projects: ReadonlyArray<PopoutProjectEntry>;
  readonly initialThreadRef: ScopedThreadRef | null;
  /** The thread currently shown in this project window, for toast scoping. */
  readonly threadRef: ScopedThreadRef | null;
  readonly window: Window;
  /** Where React draws the project workspace. */
  readonly chat: HTMLElement;
  /** Where menus, popovers, tooltips and dialogs mount. */
  readonly popups: HTMLElement;
  /** The chat, which `openProjectPopout` loads before it lists the window. */
  readonly ChatView: typeof import("./components/ChatView").default;
  readonly stopMirroringStyles: () => void;
}

export type AnyPopout = ThreadPopout | ProjectPopout;

export interface OpenProjectPopoutInput {
  readonly projects: ReadonlyArray<PopoutProjectEntry>;
  readonly initialThreadRef?: ScopedThreadRef | null | undefined;
  readonly customTitle?: string | null | undefined;
  readonly presetId?: string | null | undefined;
  readonly persistedId?: string | undefined;
}

export interface SavedProjectPopout {
  readonly id: string;
  readonly customTitle?: string | null | undefined;
  readonly presetId?: string | null | undefined;
  readonly projects: ReadonlyArray<PopoutProjectEntry>;
  readonly lastThreadRef?: ScopedThreadRef | null | undefined;
}

export interface ProjectPopoutPreset {
  readonly id: string;
  readonly name: string;
  readonly projects: ReadonlyArray<PopoutProjectEntry>;
  readonly createdAt: number;
}

const ACTIVE_PROJECT_POPOUTS_STORAGE_KEY = "t3code:project-popouts:active:v1";
const PROJECT_POPOUT_PRESETS_STORAGE_KEY = "t3code:project-popouts:presets:v1";

function newPopoutPersistId(prefix: string): string {
  return `${prefix}:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 8)}`;
}

function isValidProjectEntry(value: unknown): value is PopoutProjectEntry {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<PopoutProjectEntry>;
  return (
    typeof candidate.projectKey === "string" &&
    typeof candidate.displayName === "string" &&
    typeof candidate.defaultProjectRef === "object" &&
    candidate.defaultProjectRef !== null &&
    typeof candidate.defaultProjectRef.environmentId === "string" &&
    typeof candidate.defaultProjectRef.projectId === "string" &&
    Array.isArray(candidate.memberProjectRefs) &&
    candidate.memberProjectRefs.length > 0
  );
}

function isValidThreadRef(value: unknown): value is ScopedThreadRef {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<ScopedThreadRef>;
  return typeof candidate.environmentId === "string" && typeof candidate.threadId === "string";
}

function readStoredActiveProjectPopouts(): ReadonlyArray<SavedProjectPopout> {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(ACTIVE_PROJECT_POPOUTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const result: SavedProjectPopout[] = [];
    for (const item of parsed) {
      if (typeof item !== "object" || item === null) continue;
      const entry = item as Partial<SavedProjectPopout>;
      if (!Array.isArray(entry.projects)) continue;
      const validProjects = entry.projects.filter(isValidProjectEntry);
      if (validProjects.length === 0) continue;
      result.push({
        id: typeof entry.id === "string" ? entry.id : newPopoutPersistId("win"),
        customTitle: typeof entry.customTitle === "string" ? entry.customTitle : null,
        presetId: typeof entry.presetId === "string" ? entry.presetId : null,
        projects: validProjects,
        lastThreadRef: isValidThreadRef(entry.lastThreadRef) ? entry.lastThreadRef : null,
      });
    }
    return result;
  } catch {
    return [];
  }
}

function writeStoredActiveProjectPopouts(entries: ReadonlyArray<SavedProjectPopout>): void {
  if (typeof window === "undefined") return;
  try {
    if (entries.length === 0) {
      window.localStorage.removeItem(ACTIVE_PROJECT_POPOUTS_STORAGE_KEY);
    } else {
      window.localStorage.setItem(ACTIVE_PROJECT_POPOUTS_STORAGE_KEY, JSON.stringify(entries));
    }
  } catch {
    // ignore storage quota errors
  }
}

function readStoredProjectPopoutPresets(): ReadonlyArray<ProjectPopoutPreset> {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(PROJECT_POPOUT_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const result: ProjectPopoutPreset[] = [];
    for (const item of parsed) {
      if (typeof item !== "object" || item === null) continue;
      const entry = item as Partial<ProjectPopoutPreset>;
      if (typeof entry.id !== "string" || typeof entry.name !== "string") continue;
      if (!Array.isArray(entry.projects)) continue;
      const validProjects = entry.projects.filter(isValidProjectEntry);
      if (validProjects.length === 0) continue;
      result.push({
        id: entry.id,
        name: entry.name,
        projects: validProjects,
        createdAt: typeof entry.createdAt === "number" ? entry.createdAt : Date.now(),
      });
    }
    return result;
  } catch {
    return [];
  }
}

function writeStoredProjectPopoutPresets(presets: ReadonlyArray<ProjectPopoutPreset>): void {
  if (typeof window === "undefined") return;
  try {
    if (presets.length === 0) {
      window.localStorage.removeItem(PROJECT_POPOUT_PRESETS_STORAGE_KEY);
    } else {
      window.localStorage.setItem(PROJECT_POPOUT_PRESETS_STORAGE_KEY, JSON.stringify(presets));
    }
  } catch {
    // ignore storage quota errors
  }
}

let preservingForShutdown = false;
let restoringProjectPopouts = false;
let hasTriggeredAutoRestore = false;
let watchingMainWindowUnload = false;

function watchMainWindowUnload(): void {
  if (watchingMainWindowUnload || typeof window === "undefined") return;
  watchingMainWindowUnload = true;
  const preserve = () => {
    preservingForShutdown = true;
  };
  window.addEventListener("beforeunload", preserve);
  window.addEventListener("pagehide", preserve);
}

function toSavedProjectPopout(popout: ProjectPopout): SavedProjectPopout {
  return {
    id: popout.persistedId,
    customTitle: popout.customTitle ?? null,
    presetId: popout.presetId ?? null,
    projects: popout.projects,
    lastThreadRef: popout.threadRef ?? popout.initialThreadRef ?? null,
  };
}

function persistActiveProjectPopouts(): void {
  if (preservingForShutdown || restoringProjectPopouts) return;
  const state = useThreadPopoutStore.getState();
  const entries: SavedProjectPopout[] = [
    ...state.projectPopouts.map(toSavedProjectPopout),
    ...state.pendingRestorePopouts,
  ];
  writeStoredActiveProjectPopouts(entries);
}

export function formatProjectPopoutLabel(
  popout: Pick<ProjectPopout, "projects" | "customTitle">,
): string {
  const trimmed = popout.customTitle?.trim();
  if (trimmed) return trimmed;
  const [first, second] = popout.projects;
  if (!first) return "Workspace";
  if (popout.projects.length === 1) return first.displayName;
  if (popout.projects.length === 2 && second) return `${first.displayName} + ${second.displayName}`;
  return `${first.displayName} + ${popout.projects.length - 1}`;
}

/**
 * Threads shown in their own window. The window is an empty document this page draws into, so a
 * pop-out shares this page's connections, drafts and thread state instead of starting a client.
 *
 * Desktop only: a browser freezes the frames, timers and resize observers of a covered or
 * background page, which would freeze the pop-outs it draws. The desktop app keeps its page running.
 */
export const useThreadPopoutStore = create<{
  readonly popouts: ReadonlyArray<ThreadPopout>;
  readonly projectPopouts: ReadonlyArray<ProjectPopout>;
  /** Saved workspace presets for 1-click opening. */
  readonly presets: ReadonlyArray<ProjectPopoutPreset>;
  /** Persisted windows from last session that could not auto-open (fallback 1-click restore). */
  readonly pendingRestorePopouts: ReadonlyArray<SavedProjectPopout>;
  /**
   * The quote each pop-out last went to, by thread key. The main window keeps a quote in its URL;
   * a pop-out must leave that URL alone.
   */
  readonly citations: Readonly<Record<string, ThreadPopoutCitation>>;
  /** The pop-out the user last worked in, by key; null when that is the main window. */
  readonly workingKey: string | null;
  /** Independent target zoom factor for the main window (1 = 100%). */
  readonly mainZoom: number;
  /** Independent target zoom factor per pop-out window key (1 = 100%). */
  readonly zoomByKey: Readonly<Record<string, number>>;
}>(() => ({
  popouts: [],
  projectPopouts: [],
  presets: readStoredProjectPopoutPresets(),
  pendingRestorePopouts: [],
  citations: {},
  workingKey: null,
  mainZoom: 1,
  zoomByKey: {},
}));

const POPOUT_ZOOM_STORAGE_KEY = "t3code:popout-zoom";
const POPOUT_ZOOM_MIN = 0.5;
const POPOUT_ZOOM_MAX = 2.0;
const POPOUT_ZOOM_STEP = 0.1;
// Electron's Cmd+ / Cmd- adjusts zoomLevel by ±0.5, and zoomFactor = 1.2 ** zoomLevel.
const ELECTRON_ZOOM_STEP_RATIO = Math.sqrt(1.2);

function clampPopoutZoom(value: number): number {
  if (!Number.isFinite(value)) return 1;
  const rounded = Math.round(value * 10000) / 10000;
  return Math.min(POPOUT_ZOOM_MAX, Math.max(POPOUT_ZOOM_MIN, rounded));
}

function readStoredPopoutZoomMap(): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(POPOUT_ZOOM_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "number" && Number.isFinite(v)) out[k] = clampPopoutZoom(v);
    }
    return out;
  } catch {
    return {};
  }
}

function writeStoredPopoutZoom(persistKey: string, value: number): void {
  try {
    const map = readStoredPopoutZoomMap();
    if (persistKey !== "main" && Math.abs(value - 1) < 0.005) delete map[persistKey];
    else map[persistKey] = value;
    window.localStorage.setItem(POPOUT_ZOOM_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

function popoutPersistKeyFor(popoutKey: string): string {
  const state = useThreadPopoutStore.getState();
  const projectPopout = state.projectPopouts.find((p) => p.key === popoutKey);
  if (projectPopout) {
    return `projects:${projectPopout.projects
      .map((p) => p.projectKey)
      .toSorted()
      .join(",")}`;
  }
  return `thread:${popoutKey}`;
}

export function usePopoutZoom(popoutKey: string): number {
  return useThreadPopoutStore((state) => state.zoomByKey[popoutKey] ?? 1);
}

export function setPopoutZoom(popoutKey: string, nextZoom: number): void {
  const clamped = clampPopoutZoom(nextZoom);
  useThreadPopoutStore.setState((state) => ({
    zoomByKey: { ...state.zoomByKey, [popoutKey]: clamped },
  }));
  writeStoredPopoutZoom(popoutPersistKeyFor(popoutKey), clamped);
}

export function setMainWindowZoom(nextZoom: number): void {
  const clamped = clampPopoutZoom(nextZoom);
  useThreadPopoutStore.setState({ mainZoom: clamped });
  writeStoredPopoutZoom("main", clamped);
}

export function stepPopoutZoom(popoutKey: string, delta: number): void {
  const current = useThreadPopoutStore.getState().zoomByKey[popoutKey] ?? 1;
  setPopoutZoom(popoutKey, current + delta);
}

export function resetPopoutZoom(popoutKey: string): void {
  setPopoutZoom(popoutKey, 1);
}

export function useMainWindowZoom(): number {
  return useThreadPopoutStore((state) => state.mainZoom);
}

export function resetMainWindowZoom(): void {
  setMainWindowZoom(1);
}

export { POPOUT_ZOOM_MIN, POPOUT_ZOOM_MAX, POPOUT_ZOOM_STEP };

function readElectronZoomFactor(): number {
  const fromBridge = window.desktopBridge?.getWindowZoomFactor?.();
  if (typeof fromBridge === "number" && Number.isFinite(fromBridge) && fromBridge > 0) {
    return fromBridge;
  }
  return 1;
}

function readElectronZoomStep(): number {
  return Math.round(Math.log(readElectronZoomFactor()) / Math.log(ELECTRON_ZOOM_STEP_RATIO));
}

function readBaseFontSizes(): {
  readonly interfaceSize: number;
  readonly codeSize: number;
  readonly promptSize: number | null;
} {
  const root = document.documentElement;
  const dataInterface = Number.parseFloat(root.dataset.baseFontInterface ?? "");
  const dataCode = Number.parseFloat(root.dataset.baseFontCode ?? "");
  const rawDataPrompt = root.dataset.baseFontPrompt;
  const interfaceSize = Number.isFinite(dataInterface)
    ? dataInterface
    : Number.parseFloat(root.style.fontSize) || 16;
  const codeSize = Number.isFinite(dataCode)
    ? dataCode
    : Number.parseFloat(root.style.getPropertyValue("--font-size-code")) || 13;
  let promptSize: number | null = null;
  if (rawDataPrompt !== undefined) {
    const parsed = rawDataPrompt ? Number.parseFloat(rawDataPrompt) : Number.NaN;
    promptSize = Number.isFinite(parsed) ? parsed : null;
  } else {
    const rawStylePrompt = root.style.getPropertyValue("--font-size-prompt").trim();
    const parsed = rawStylePrompt.endsWith("px") ? Number.parseFloat(rawStylePrompt) : Number.NaN;
    promptSize = Number.isFinite(parsed) ? parsed : null;
  }
  return { interfaceSize, codeSize, promptSize };
}

function applyDocumentZoomScale(targetDoc: Document, targetZoom: number): void {
  const electronZoom = readElectronZoomFactor();
  const effectiveFactor = Math.min(2.5, Math.max(0.4, targetZoom / electronZoom));
  const { interfaceSize, codeSize, promptSize } = readBaseFontSizes();
  const root = targetDoc.documentElement;
  const scaleStr = effectiveFactor.toFixed(4);
  const nextFontSize = `${(interfaceSize * effectiveFactor).toFixed(2)}px`;
  const nextCodeSize = `${(codeSize * effectiveFactor).toFixed(2)}px`;
  const nextPromptSize =
    promptSize === null ? null : `${(promptSize * effectiveFactor).toFixed(2)}px`;

  if (root.dataset.zoomScale !== scaleStr) {
    root.dataset.zoomScale = scaleStr;
  }
  if (root.style.fontSize !== nextFontSize) {
    root.style.fontSize = nextFontSize;
  }
  if (root.style.getPropertyValue("--font-size-code") !== nextCodeSize) {
    root.style.setProperty("--font-size-code", nextCodeSize);
  }
  if (root.style.getPropertyValue("--diffs-font-size") !== nextCodeSize) {
    root.style.setProperty("--diffs-font-size", nextCodeSize);
  }
  if (
    nextPromptSize !== null &&
    root.style.getPropertyValue("--font-size-prompt") !== nextPromptSize
  ) {
    root.style.setProperty("--font-size-prompt", nextPromptSize);
  }
}

let lastElectronZoomStep: number | null = null;
let mainZoomRaf: number | null = null;

function resolveFocusedZoomTarget(): "main" | string {
  const focusedPopout = focusedThreadPopout();
  if (focusedPopout) return focusedPopout.key;
  if (document.hasFocus()) return "main";
  const state = useThreadPopoutStore.getState();
  const { workingKey } = state;
  if (
    workingKey !== null &&
    (state.popouts.some((p) => p.key === workingKey) ||
      state.projectPopouts.some((p) => p.key === workingKey))
  ) {
    return workingKey;
  }
  return "main";
}

function syncAllWindowScales(): void {
  const state = useThreadPopoutStore.getState();
  applyDocumentZoomScale(document, state.mainZoom);
  for (const popout of state.popouts) {
    if (!popout.window.closed) {
      applyDocumentZoomScale(popout.window.document, state.zoomByKey[popout.key] ?? 1);
    }
  }
  for (const popout of state.projectPopouts) {
    if (!popout.window.closed) {
      applyDocumentZoomScale(popout.window.document, state.zoomByKey[popout.key] ?? 1);
    }
  }
}

function handlePotentialElectronZoomChange(): void {
  const nextStep = readElectronZoomStep();
  if (lastElectronZoomStep === null) {
    lastElectronZoomStep = nextStep;
    syncAllWindowScales();
    return;
  }
  if (nextStep !== lastElectronZoomStep) {
    const prevStep = lastElectronZoomStep;
    lastElectronZoomStep = nextStep;
    const deltaSteps = nextStep - prevStep;
    const target = resolveFocusedZoomTarget();
    const isExplicitReset = nextStep === 0 && Math.abs(deltaSteps) > 1;
    if (target === "main") {
      const current = useThreadPopoutStore.getState().mainZoom;
      const nextZoom = isExplicitReset
        ? 1
        : clampPopoutZoom(current * ELECTRON_ZOOM_STEP_RATIO ** deltaSteps);
      setMainWindowZoom(nextZoom);
    } else {
      const current = useThreadPopoutStore.getState().zoomByKey[target] ?? 1;
      const nextZoom = isExplicitReset
        ? 1
        : clampPopoutZoom(current * ELECTRON_ZOOM_STEP_RATIO ** deltaSteps);
      setPopoutZoom(target, nextZoom);
    }
  }
  syncAllWindowScales();
  if (mainZoomRaf === null) {
    mainZoomRaf = window.requestAnimationFrame(() => {
      mainZoomRaf = null;
      syncAllWindowScales();
    });
  }
}

/**
 * Decouples main and pop-out window zoom in Electron so Cmd+/Cmd-/Cmd+0 only zooms whichever
 * window is currently focused instead of scaling every window together.
 */
export function startIndependentZoomController(): () => void {
  if (!threadPopoutsSupported) return () => {};
  watchMainWindowFocus();
  const initialFactor = readElectronZoomFactor();
  lastElectronZoomStep = Math.round(
    Math.log(initialFactor) / Math.log(ELECTRON_ZOOM_STEP_RATIO),
  );
  const storedMap = readStoredPopoutZoomMap();
  const initialMainZoom =
    storedMap.main !== undefined ? storedMap.main : clampPopoutZoom(initialFactor);
  useThreadPopoutStore.setState({ mainZoom: initialMainZoom });
  syncAllWindowScales();

  const onMainResize = () => handlePotentialElectronZoomChange();
  window.addEventListener("resize", onMainResize);
  const stopSub = useThreadPopoutStore.subscribe((state, prev) => {
    if (state.mainZoom !== prev.mainZoom) {
      applyDocumentZoomScale(document, state.mainZoom);
    }
  });
  return () => {
    window.removeEventListener("resize", onMainResize);
    stopSub();
    if (mainZoomRaf !== null) {
      window.cancelAnimationFrame(mainZoomRaf);
      mainZoomRaf = null;
    }
  };
}

export function hasPopoutWindow(
  state: {
    readonly popouts: ReadonlyArray<ThreadPopout>;
    readonly projectPopouts: ReadonlyArray<ProjectPopout>;
  },
  entry: AnyPopout,
): boolean {
  return (
    state.popouts.includes(entry as ThreadPopout) ||
    state.projectPopouts.includes(entry as ProjectPopout)
  );
}

export interface ThreadPopoutCitation {
  readonly citation: AssistantCitation;
  /** Changes on every click, so the same quote can be revealed again. */
  readonly activation: string;
}

export const threadPopoutsSupported = isElectron;

// `window.open` reuses a window that has the same name, and a closing window keeps its name for a
// moment. A fresh name for each pop-out always makes a new window.
let openedPopouts = 0;

function findThreadPopout(threadRef: ScopedThreadRef): ThreadPopout | undefined {
  const key = scopedThreadKey(threadRef);
  return useThreadPopoutStore.getState().popouts.find((popout) => popout.key === key);
}

function findProjectPopoutByKey(key: string): ProjectPopout | undefined {
  return useThreadPopoutStore.getState().projectPopouts.find((popout) => popout.key === key);
}

export function useThreadPopout(threadRef: ScopedThreadRef | null): ThreadPopout | undefined {
  const key = threadRef === null ? null : scopedThreadKey(threadRef);
  return useThreadPopoutStore((state) => state.popouts.find((popout) => popout.key === key));
}

export function listProjectPopouts(): ReadonlyArray<ProjectPopout> {
  return useThreadPopoutStore.getState().projectPopouts;
}

export function findProjectPopoutsContaining(projectKey: string): ReadonlyArray<ProjectPopout> {
  return useThreadPopoutStore
    .getState()
    .projectPopouts.filter((popout) =>
      popout.projects.some((project) => project.projectKey === projectKey),
    );
}

export function revealProjectPopoutByKey(key: string): boolean {
  const popout = findProjectPopoutByKey(key);
  if (popout) void window.desktopBridge?.revealThreadPopout(popout.name);
  return popout !== undefined;
}

export function addProjectToPopout(key: string, entry: PopoutProjectEntry): void {
  useThreadPopoutStore.setState((state) => ({
    projectPopouts: state.projectPopouts.map((popout) => {
      if (popout.key !== key) return popout;
      if (popout.projects.some((existing) => existing.projectKey === entry.projectKey)) {
        return popout;
      }
      return { ...popout, projects: [...popout.projects, entry] };
    }),
  }));
  persistActiveProjectPopouts();
  revealProjectPopoutByKey(key);
}

export function removeProjectFromPopout(key: string, projectKey: string): void {
  const popout = findProjectPopoutByKey(key);
  if (!popout) return;
  const remaining = popout.projects.filter((project) => project.projectKey !== projectKey);
  if (remaining.length === 0) {
    closeProjectPopoutByKey(key);
    return;
  }
  useThreadPopoutStore.setState((state) => ({
    projectPopouts: state.projectPopouts.map((entry) =>
      entry.key === key ? { ...entry, projects: remaining } : entry,
    ),
  }));
  persistActiveProjectPopouts();
}

export function setProjectPopoutTitle(key: string, customTitle: string | null): void {
  const normalized = customTitle?.trim() || null;
  useThreadPopoutStore.setState((state) => ({
    projectPopouts: state.projectPopouts.map((current) =>
      current.key === key ? { ...current, customTitle: normalized } : current,
    ),
  }));
  persistActiveProjectPopouts();
}

export function setProjectPopoutProjects(
  key: string,
  projects: ReadonlyArray<PopoutProjectEntry>,
): void {
  if (projects.length === 0) return;
  useThreadPopoutStore.setState((state) => ({
    projectPopouts: state.projectPopouts.map((current) =>
      current.key === key ? { ...current, projects: [...projects] } : current,
    ),
  }));
  persistActiveProjectPopouts();
}

export function toggleProjectInPopout(key: string, entry: PopoutProjectEntry): void {
  const popout = findProjectPopoutByKey(key);
  if (!popout) return;
  if (popout.projects.some((existing) => existing.projectKey === entry.projectKey)) {
    removeProjectFromPopout(key, entry.projectKey);
  } else {
    useThreadPopoutStore.setState((state) => ({
      projectPopouts: state.projectPopouts.map((current) =>
        current.key === key ? { ...current, projects: [...current.projects, entry] } : current,
      ),
    }));
    persistActiveProjectPopouts();
  }
}

/** Saves (or updates) a pop-out window's project set & title as a reusable workspace preset. */
export function saveProjectPopoutAsPreset(key: string): ProjectPopoutPreset | null {
  const popout = findProjectPopoutByKey(key);
  if (!popout || popout.projects.length === 0) return null;
  const state = useThreadPopoutStore.getState();
  const existing = popout.presetId
    ? state.presets.find((preset) => preset.id === popout.presetId)
    : undefined;
  const name = formatProjectPopoutLabel(popout);
  const saved: ProjectPopoutPreset = {
    id: existing?.id ?? newPopoutPersistId("preset"),
    name,
    projects: [...popout.projects],
    createdAt: existing?.createdAt ?? Date.now(),
  };
  const nextPresets = existing
    ? state.presets.map((preset) => (preset.id === saved.id ? saved : preset))
    : [...state.presets, saved];
  useThreadPopoutStore.setState((current) => ({
    presets: nextPresets,
    projectPopouts: current.projectPopouts.map((entry) =>
      entry.key === key ? { ...entry, presetId: saved.id } : entry,
    ),
  }));
  writeStoredProjectPopoutPresets(nextPresets);
  persistActiveProjectPopouts();
  return saved;
}

/** Deletes a saved workspace preset. */
export function deleteProjectPopoutPreset(presetId: string): void {
  const state = useThreadPopoutStore.getState();
  const nextPresets = state.presets.filter((preset) => preset.id !== presetId);
  useThreadPopoutStore.setState((current) => ({
    presets: nextPresets,
    projectPopouts: current.projectPopouts.map((entry) =>
      entry.presetId === presetId ? { ...entry, presetId: null } : entry,
    ),
  }));
  writeStoredProjectPopoutPresets(nextPresets);
  persistActiveProjectPopouts();
}

/** Opens a saved workspace preset, or reveals its window if already open. */
export async function openProjectPopoutPreset(
  preset: ProjectPopoutPreset,
  loadChat: () => Promise<typeof import("./components/threadPopoutChat")>,
): Promise<boolean> {
  const existing = useThreadPopoutStore
    .getState()
    .projectPopouts.find((popout) => popout.presetId === preset.id);
  if (existing) {
    revealProjectPopoutByKey(existing.key);
    return true;
  }
  return openProjectPopout(
    {
      projects: preset.projects,
      customTitle: preset.name,
      presetId: preset.id,
    },
    loadChat,
  );
}

/** Auto-restores project workspace windows persisted from the previous session. */
export async function restorePersistedProjectPopouts(
  loadChat: () => Promise<typeof import("./components/threadPopoutChat")>,
): Promise<void> {
  if (!threadPopoutsSupported || hasTriggeredAutoRestore) return;
  hasTriggeredAutoRestore = true;
  preservingForShutdown = false;
  const saved = readStoredActiveProjectPopouts();
  if (saved.length === 0) return;
  restoringProjectPopouts = true;
  const failed: SavedProjectPopout[] = [];
  try {
    for (const entry of saved) {
      if (preservingForShutdown) return;
      const alreadyOpen = useThreadPopoutStore
        .getState()
        .projectPopouts.some((popout) => popout.persistedId === entry.id);
      if (alreadyOpen) continue;
      const opened = await openProjectPopout(
        {
          persistedId: entry.id,
          projects: entry.projects,
          customTitle: entry.customTitle ?? null,
          presetId: entry.presetId ?? null,
          initialThreadRef: entry.lastThreadRef ?? null,
        },
        loadChat,
      );
      if (!opened) failed.push(entry);
    }
  } finally {
    restoringProjectPopouts = false;
    useThreadPopoutStore.setState({ pendingRestorePopouts: failed });
    persistActiveProjectPopouts();
  }
}

/** Manually retries restoring any persisted workspace windows that could not auto-open. */
export async function restorePendingProjectPopouts(
  loadChat: () => Promise<typeof import("./components/threadPopoutChat")>,
): Promise<void> {
  const pending = useThreadPopoutStore.getState().pendingRestorePopouts;
  if (pending.length === 0) return;
  restoringProjectPopouts = true;
  const stillFailed: SavedProjectPopout[] = [];
  try {
    for (const entry of pending) {
      const opened = await openProjectPopout(
        {
          persistedId: entry.id,
          projects: entry.projects,
          customTitle: entry.customTitle ?? null,
          presetId: entry.presetId ?? null,
          initialThreadRef: entry.lastThreadRef ?? null,
        },
        loadChat,
      );
      if (!opened) stillFailed.push(entry);
    }
  } finally {
    restoringProjectPopouts = false;
    useThreadPopoutStore.setState({ pendingRestorePopouts: stillFailed });
    persistActiveProjectPopouts();
  }
}

export function dismissPendingRestorePopouts(): void {
  useThreadPopoutStore.setState({ pendingRestorePopouts: [] });
  persistActiveProjectPopouts();
}

/**
 * The pop-out the user is working in, if it is not the main window. The app's dialogs and toasts
 * are hosted once, in the main window's tree; they draw in this window so the user sees them.
 */
export function useWorkingThreadPopout(): AnyPopout | undefined {
  return useThreadPopoutStore(
    (state) =>
      state.popouts.find((popout) => popout.key === state.workingKey) ??
      state.projectPopouts.find((popout) => popout.key === state.workingKey),
  );
}

let watchingMainWindowFocus = false;
function watchMainWindowFocus(): void {
  if (watchingMainWindowFocus) return;
  watchingMainWindowFocus = true;
  const markMainActive = () => {
    if (useThreadPopoutStore.getState().workingKey !== null) {
      useThreadPopoutStore.setState({ workingKey: null });
    }
  };
  window.addEventListener("focus", markMainActive);
  window.addEventListener("pointerdown", markMainActive, true);
  window.addEventListener("keydown", markMainActive, true);
}

function watchPopoutWindowFocus(child: Window, key: string): void {
  const markPopoutActive = () => {
    if (useThreadPopoutStore.getState().workingKey !== key) {
      useThreadPopoutStore.setState({ workingKey: key });
    }
  };
  child.addEventListener("focus", markPopoutActive);
  child.addEventListener("pointerdown", markPopoutActive, true);
  child.addEventListener("keydown", markPopoutActive, true);
}

export function isThreadPoppedOut(threadRef: ScopedThreadRef): boolean {
  return findThreadPopout(threadRef) !== undefined;
}

/** The window that shows the thread by itself, if it has one. */
export function threadPopoutWindow(threadRef: ScopedThreadRef): Window | undefined {
  return findThreadPopout(threadRef)?.window;
}

/** Whether the user is looking at the thread in its own window. */
export function isThreadPopoutFocused(threadRef: ScopedThreadRef): boolean {
  return findThreadPopout(threadRef)?.window.document.hasFocus() ?? false;
}

/** Shows a quote of the thread in its own window. */
export function showThreadPopoutCitation(
  threadRef: ScopedThreadRef,
  citation: ThreadPopoutCitation,
): void {
  useThreadPopoutStore.setState((state) => ({
    citations: { ...state.citations, [scopedThreadKey(threadRef)]: citation },
  }));
}

/** The pop-out that has the keyboard, if one does. */
export function focusedThreadPopout(): AnyPopout | undefined {
  const state = useThreadPopoutStore.getState();
  return (
    state.popouts.find((popout) => popout.window.document.hasFocus()) ??
    state.projectPopouts.find((popout) => popout.window.document.hasFocus())
  );
}

let inputWindow: Window | null = typeof window === "undefined" ? null : window;
const inputWindowListeners = new Set<() => void>();

/** Records presses and keys in a window; a thread pop-out's must be tracked as well as this page's. */
function trackInputWindow(view: Window): void {
  const record = () => {
    if (inputWindow === view) return;
    inputWindow = view;
    for (const listener of inputWindowListeners) listener();
  };
  // Assistive technology can click or open a menu without a press or key before it.
  for (const type of ["pointerdown", "keydown", "click", "contextmenu"]) {
    view.addEventListener(type, record, { capture: true });
  }
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  trackInputWindow(window);
}

/** Runs `listener` when the user presses or types in another window than the last time. */
export function onInputWindowChange(listener: () => void): () => void {
  inputWindowListeners.add(listener);
  return () => inputWindowListeners.delete(listener);
}

/**
 * The pop-out the user last pressed or typed in, if that was not the main window. On macOS a
 * right-click in an inactive window leaves the keyboard in the active one, so focus can name a
 * window the user did not click.
 */
export function lastInputThreadPopout(): AnyPopout | undefined {
  const state = useThreadPopoutStore.getState();
  return (
    state.popouts.find((popout) => popout.window === inputWindow) ??
    state.projectPopouts.find((popout) => popout.window === inputWindow)
  );
}

/**
 * The clipboard of the window the user is working in. A document can write to the clipboard only
 * while it has focus, and a click in a pop-out leaves this page's document without it.
 */
export function focusedClipboard(): Clipboard {
  return (focusedThreadPopout()?.window.navigator ?? navigator).clipboard;
}

/**
 * Raises the thread's window, and says whether it has one. A page cannot raise an Electron window
 * by itself.
 */
export function revealThreadPopout(threadRef: ScopedThreadRef): boolean {
  const popout = findThreadPopout(threadRef);
  if (popout) void window.desktopBridge?.revealThreadPopout(popout.name);
  return popout !== undefined;
}

interface WindowControlsOverlay extends EventTarget {
  readonly visible: boolean;
}

function windowControlsOverlayOf(view: Window | null): WindowControlsOverlay | undefined {
  const navigator: (Navigator & { windowControlsOverlay?: WindowControlsOverlay }) | undefined =
    view?.navigator;
  return navigator?.windowControlsOverlay;
}

/**
 * Copies this page's styles and root attributes into `child`, and keeps them current. The `wco`
 * class is the child's own: each window reports whether its native buttons cover its page.
 */
function mirrorDocumentStyles(child: Document, popoutKey: string): () => void {
  const copies = new Map<Node, Node>();
  const overlay = windowControlsOverlayOf(child.defaultView);
  const view = child.defaultView;
  const readTargetZoom = () => useThreadPopoutStore.getState().zoomByKey[popoutKey] ?? 1;
  const syncScale = () => applyDocumentZoomScale(child, readTargetZoom());
  let scaleRaf: number | null = null;
  const scheduleSyncScale = () => {
    handlePotentialElectronZoomChange();
    syncScale();
    if (view && scaleRaf === null) {
      scaleRaf = view.requestAnimationFrame(() => {
        scaleRaf = null;
        syncScale();
      });
    }
  };
  const syncHead = () => {
    const sources = document.head.querySelectorAll('style, link[rel="stylesheet"]');
    const live = new Set<Node>(sources);
    for (const [source, copy] of copies) {
      if (live.has(source)) continue;
      copy.parentNode?.removeChild(copy);
      copies.delete(source);
    }
    for (const source of sources) {
      const previous = copies.get(source);
      if (previous?.textContent === source.textContent) continue;
      const copy = child.importNode(source, true);
      if (previous) previous.parentNode?.replaceChild(copy, previous);
      else child.head.appendChild(copy);
      copies.set(source, copy);
    }
  };
  const syncRoot = () => {
    const source = document.documentElement;
    for (const name of child.documentElement.getAttributeNames()) {
      if (name === "data-zoom-scale") continue;
      if (!source.hasAttribute(name)) child.documentElement.removeAttribute(name);
    }
    for (const name of source.getAttributeNames()) {
      if (name === "data-zoom-scale") continue;
      child.documentElement.setAttribute(name, source.getAttribute(name) ?? "");
    }
    child.documentElement.classList.toggle("wco", overlay?.visible === true);
    syncScale();
  };
  syncHead();
  syncRoot();
  // A theme's own CSS is a constructed sheet, which only the document that made it can use.
  const themeCopy = view ? new view.CSSStyleSheet() : null;
  const syncThemeCss = () => themeCopy?.replaceSync(readAppliedThemeCss());
  if (themeCopy) child.adoptedStyleSheets = [themeCopy];
  syncThemeCss();
  const stopThemeCss = subscribeThemeCss(syncThemeCss);
  const headObserver = new MutationObserver(syncHead);
  headObserver.observe(document.head, { childList: true, subtree: true, characterData: true });
  const rootObserver = new MutationObserver(syncRoot);
  rootObserver.observe(document.documentElement, { attributes: true });
  overlay?.addEventListener("geometrychange", syncRoot);
  view?.addEventListener("resize", scheduleSyncScale);
  window.addEventListener("resize", scheduleSyncScale);
  const stopZoomSub = useThreadPopoutStore.subscribe((state, prev) => {
    if (state.zoomByKey[popoutKey] !== prev.zoomByKey[popoutKey]) syncScale();
  });
  return () => {
    if (view && scaleRaf !== null) view.cancelAnimationFrame(scaleRaf);
    headObserver.disconnect();
    rootObserver.disconnect();
    overlay?.removeEventListener("geometrychange", syncRoot);
    view?.removeEventListener("resize", scheduleSyncScale);
    window.removeEventListener("resize", scheduleSyncScale);
    stopZoomSub();
    stopThemeCss();
  };
}

/**
 * Marks the pop-out's body while macOS draws its window buttons over the page, which it does
 * except in full screen. A new pop-out starts windowed unless it opens from a full screen window;
 * then the desktop app sends its state once at creation. The root's attributes are this page's,
 * which `mirrorDocumentStyles` copies over.
 */
function trackWindowButtons(child: Document, name: string): () => void {
  if (!isMacPlatform(navigator.platform)) return () => {};
  child.body.toggleAttribute("data-popout-window-buttons", true);
  const onChange = window.desktopBridge?.onWindowFullscreenStateChange;
  if (typeof onChange !== "function") return () => {};
  return onChange((fullscreen) => {
    child.body.toggleAttribute("data-popout-window-buttons", !fullscreen);
    child.body.toggleAttribute("data-window-fullscreen", fullscreen);
  }, name);
}

/**
 * A node made by another window's document is not an instance of this page's `Element`, which
 * breaks `instanceof` checks across the app and its libraries. React, and libraries that portal
 * into a node of their own, make nodes with the document they draw in. The pop-out's document
 * makes them with this page's document instead, and adopts them when they are inserted.
 */
function makeNodesWithThisDocument(child: Document): void {
  Object.defineProperties(child, {
    createElement: { value: document.createElement.bind(document) },
    createElementNS: { value: document.createElementNS.bind(document) },
    createTextNode: { value: document.createTextNode.bind(document) },
    createComment: { value: document.createComment.bind(document) },
    createDocumentFragment: { value: document.createDocumentFragment.bind(document) },
  });
}

function createPopoutContainer(child: Document): HTMLElement {
  const container = document.createElement("div");
  child.body.appendChild(container);
  return container;
}

/**
 * The packaged app loads its styles from files. A chat drawn before they arrive is measured
 * unstyled, and the timeline keeps the widest width it has measured.
 */
function stylesLoaded(child: Document): Promise<unknown> {
  const pending = [
    ...child.head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'),
  ].filter((link) => link.sheet === null);
  return Promise.all(
    pending.map(
      (link) =>
        new Promise((resolve) => {
          link.addEventListener("load", resolve, { once: true });
          link.addEventListener("error", resolve, { once: true });
        }),
    ),
  );
}

const opening = new Set<string>();
// One entry for each open that is still waiting. `closeAllThreadPopouts` calls them.
const cancelPendingOpens = new Set<() => void>();

/**
 * Opens the thread in its own window, or raises the one it already has. False when the window
 * could not be made; a request that another one overtakes is not a failure. `popOutThread`
 * reports a failure to the user.
 */
export async function openThreadPopout(
  threadRef: ScopedThreadRef,
  // The caller imports the chat. The EPUB preview page bundles this store too, and an import()
  // here makes Rolldown move the main page's modules into extra eagerly loaded chunks.
  loadChat: () => Promise<typeof import("./components/threadPopoutChat")>,
): Promise<boolean> {
  if (revealThreadPopout(threadRef)) return true;
  const key = scopedThreadKey(threadRef);
  // A second request for the same thread can arrive while the first one waits.
  if (opening.has(key)) return true;
  opening.add(key);
  let cancelled = false;
  // The window and its style mirror until the store lists them. An open that stops before then
  // closes both.
  let pending: { readonly window: Window; readonly stopMirroringStyles: () => void } | null = null;
  const cancel = () => {
    cancelled = true;
    pending?.window.close();
  };
  cancelPendingOpens.add(cancel);
  try {
    openedPopouts += 1;
    const name = `t3-thread-popout:${openedPopouts}`;
    await window.desktopBridge?.allowThreadPopout(name);
    if (cancelled) return true;
    const child = window.open("about:blank", name, "popup");
    if (child === null) return false;
    const storedZoom = readStoredPopoutZoomMap()[`thread:${key}`] ?? 1;
    useThreadPopoutStore.setState((state) => ({
      zoomByKey: { ...state.zoomByKey, [key]: storedZoom },
    }));
    makeNodesWithThisDocument(child.document);
    trackPenPresses(child.document);
    trackInputWindow(child);
    const stopMirroringDocument = mirrorDocumentStyles(child.document, key);
    const stopTrackingWindowButtons = trackWindowButtons(child.document, name);
    const stopMirroringStyles = () => {
      stopMirroringDocument();
      stopTrackingWindowButtons();
    };
    pending = { window: child, stopMirroringStyles };
    // A window closed while it gets ready never reports its styles as loaded.
    const closed = new Promise<"closed">((resolve) => {
      child.addEventListener("pagehide", () => resolve("closed"), { once: true });
    });
    // The chat loads here, with the first pop-out, so pages without one do not download it. It
    // must not load under Suspense instead: React holds a suspended tree back for a moment before
    // it shows it, and the composer's editor is destroyed when its first render is not shown at
    // once.
    const ready = await Promise.race([
      Promise.all([loadChat(), stylesLoaded(child.document)]),
      closed,
    ]);
    if (ready === "closed" || cancelled || child.closed) return true;
    // The chat's file icons point at a sprite, which they find only in their own document.
    ready[0].ensurePierreIconSprite(child.document);
    const popout: ThreadPopout = {
      key,
      name,
      threadRef,
      window: child,
      chat: createPopoutContainer(child.document),
      popups: createPopoutContainer(child.document),
      ChatView: ready[0].ChatView,
      stopMirroringStyles,
    };
    // The user closing the window returns the thread to the main window.
    child.addEventListener("pagehide", () => closeThreadPopout(threadRef));
    watchMainWindowFocus();
    watchPopoutWindowFocus(child, key);
    // A new window opens in front, but the user can leave it while the chat loads.
    useThreadPopoutStore.setState((state) => ({
      popouts: [...state.popouts, popout],
      workingKey: child.document.hasFocus() ? key : state.workingKey,
    }));
    pending = null;
    return true;
  } finally {
    // Also when the chat fails to load, which `popOutThread` reports.
    pending?.stopMirroringStyles();
    pending?.window.close();
    opening.delete(key);
    cancelPendingOpens.delete(cancel);
  }
}

/**
 * Opens a new multi-project workspace pop-out window.
 */
export async function openProjectPopout(
  input: OpenProjectPopoutInput,
  loadChat: () => Promise<typeof import("./components/threadPopoutChat")>,
): Promise<boolean> {
  if (input.projects.length === 0) return false;
  openedPopouts += 1;
  const popoutSeq = openedPopouts;
  const key = `workspace:${popoutSeq}`;
  const name = `t3-thread-popout:${popoutSeq}`;
  let cancelled = false;
  let pending: { readonly window: Window; readonly stopMirroringStyles: () => void } | null = null;
  const cancel = () => {
    cancelled = true;
    pending?.window.close();
  };
  cancelPendingOpens.add(cancel);
  try {
    await window.desktopBridge?.allowThreadPopout(name);
    if (cancelled) return true;
    const child = window.open("about:blank", name, "popup");
    if (child === null) return false;
    const persistKey = `projects:${input.projects
      .map((p) => p.projectKey)
      .toSorted()
      .join(",")}`;
    const storedZoom = readStoredPopoutZoomMap()[persistKey] ?? 1;
    useThreadPopoutStore.setState((state) => ({
      zoomByKey: { ...state.zoomByKey, [key]: storedZoom },
    }));
    makeNodesWithThisDocument(child.document);
    trackPenPresses(child.document);
    trackInputWindow(child);
    const stopMirroringDocument = mirrorDocumentStyles(child.document, key);
    const stopTrackingWindowButtons = trackWindowButtons(child.document, name);
    const stopMirroringStyles = () => {
      stopMirroringDocument();
      stopTrackingWindowButtons();
    };
    pending = { window: child, stopMirroringStyles };
    const closed = new Promise<"closed">((resolve) => {
      child.addEventListener("pagehide", () => resolve("closed"), { once: true });
    });
    const ready = await Promise.race([
      Promise.all([loadChat(), stylesLoaded(child.document)]),
      closed,
    ]);
    if (ready === "closed" || cancelled || child.closed) return true;
    ready[0].ensurePierreIconSprite(child.document);
    const popout: ProjectPopout = {
      key,
      persistedId: input.persistedId ?? newPopoutPersistId("win"),
      name,
      customTitle: input.customTitle ?? null,
      presetId: input.presetId ?? null,
      projects: [...input.projects],
      initialThreadRef: input.initialThreadRef ?? null,
      threadRef: input.initialThreadRef ?? null,
      window: child,
      chat: createPopoutContainer(child.document),
      popups: createPopoutContainer(child.document),
      ChatView: ready[0].ChatView,
      stopMirroringStyles,
    };
    watchMainWindowUnload();
    child.addEventListener("pagehide", () => closeProjectPopoutByKey(key));
    watchMainWindowFocus();
    watchPopoutWindowFocus(child, key);
    useThreadPopoutStore.setState((state) => ({
      projectPopouts: [...state.projectPopouts, popout],
      workingKey: child.document.hasFocus() ? key : state.workingKey,
    }));
    persistActiveProjectPopouts();
    pending = null;
    return true;
  } finally {
    pending?.stopMirroringStyles();
    pending?.window.close();
    cancelPendingOpens.delete(cancel);
  }
}

/** Closes every pop-out. Nothing draws into them once the part of the app that does is gone. */
export function closeAllThreadPopouts(): void {
  // Preserve active project pop-out snapshots in localStorage across reload/shutdown.
  preservingForShutdown = true;
  for (const cancel of cancelPendingOpens) cancel();
  const state = useThreadPopoutStore.getState();
  for (const popout of state.popouts) closeThreadPopout(popout.threadRef);
  for (const popout of state.projectPopouts) closeProjectPopoutByKey(popout.key);
}

/** Updates the active thread shown in a project pop-out window (used by toast scoping & persistence). */
export function setProjectPopoutActiveThread(
  key: string,
  threadRef: ScopedThreadRef | null,
): void {
  let changed = false;
  useThreadPopoutStore.setState((state) => {
    const current = state.projectPopouts.find((entry) => entry.key === key);
    if (!current) return state;
    if (
      current.threadRef?.environmentId === threadRef?.environmentId &&
      current.threadRef?.threadId === threadRef?.threadId
    ) {
      return state;
    }
    changed = true;
    return {
      projectPopouts: state.projectPopouts.map((entry) =>
        entry.key === key ? { ...entry, threadRef } : entry,
      ),
    };
  });
  if (changed) persistActiveProjectPopouts();
}

/** Closes a project workspace pop-out window by key. */
export function closeProjectPopoutByKey(key: string): void {
  const popout = findProjectPopoutByKey(key);
  if (!popout) return;
  if (inputWindow === popout.window) {
    inputWindow = typeof window === "undefined" ? null : window;
  }
  useThreadPopoutStore.setState((state) => {
    const { [popout.key]: _zoom, ...zoomByKey } = state.zoomByKey;
    return {
      projectPopouts: state.projectPopouts.filter((entry) => entry !== popout),
      workingKey: state.workingKey === popout.key ? null : state.workingKey,
      zoomByKey,
    };
  });
  persistActiveProjectPopouts();
  popout.stopMirroringStyles();
  popout.window.close();
}

/** Closes the thread's window, which returns the thread to the main window. */
export function closeThreadPopout(threadRef: ScopedThreadRef): void {
  const popout = findThreadPopout(threadRef);
  if (!popout) return;
  if (inputWindow === popout.window) {
    inputWindow = typeof window === "undefined" ? null : window;
  }
  useThreadPopoutStore.setState((state) => {
    const { [popout.key]: _citation, ...citations } = state.citations;
    const { [popout.key]: _zoom, ...zoomByKey } = state.zoomByKey;
    return {
      popouts: state.popouts.filter((entry) => entry !== popout),
      citations,
      workingKey: state.workingKey === popout.key ? null : state.workingKey,
      zoomByKey,
    };
  });
  popout.stopMirroringStyles();
  popout.window.close();
}
