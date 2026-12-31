import { type EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedProjectRef, ScopedThreadRef } from "@t3tools/contracts/environment";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
  addProjectToPopout,
  closeProjectPopoutByKey,
  deleteProjectPopoutPreset,
  formatProjectPopoutLabel,
  POPOUT_ZOOM_MAX,
  POPOUT_ZOOM_MIN,
  type PopoutProjectEntry,
  type ProjectPopout,
  removeProjectFromPopout,
  resetMainWindowZoom,
  resetPopoutZoom,
  saveProjectPopoutAsPreset,
  setMainWindowZoom,
  setPopoutZoom,
  setProjectPopoutActiveThread,
  setProjectPopoutTitle,
  stepPopoutZoom,
  toggleProjectInPopout,
  useThreadPopoutStore,
} from "./threadPopoutStore";

const ACTIVE_STORAGE_KEY = "t3code:project-popouts:active:v1";
const PRESETS_STORAGE_KEY = "t3code:project-popouts:presets:v1";
const ZOOM_STORAGE_KEY = "t3code:popout-zoom";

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

function makeProject(key: string, displayName: string): PopoutProjectEntry {
  const ref: ScopedProjectRef = {
    environmentId: "env-local" as EnvironmentId,
    projectId: ProjectId.make(key),
  };
  return {
    projectKey: key,
    displayName,
    defaultProjectRef: ref,
    memberProjectRefs: [ref],
  };
}

function makeThreadRef(threadId: string): ScopedThreadRef {
  return {
    environmentId: "env-local" as EnvironmentId,
    threadId: ThreadId.make(threadId),
  };
}

function makeFakeProjectPopout(
  overrides: Partial<ProjectPopout> & {
    readonly key: string;
    readonly projects: ReadonlyArray<PopoutProjectEntry>;
  },
): {
  readonly popout: ProjectPopout;
  readonly closeWindow: ReturnType<typeof vi.fn>;
  readonly stopMirroringStyles: ReturnType<typeof vi.fn>;
} {
  const closeWindow = vi.fn();
  const stopMirroringStyles = vi.fn();
  const popout: ProjectPopout = {
    key: overrides.key,
    persistedId: overrides.persistedId ?? `win:${overrides.key}`,
    name: overrides.name ?? `t3-thread-popout:${overrides.key}`,
    customTitle: overrides.customTitle ?? null,
    presetId: overrides.presetId ?? null,
    projects: overrides.projects,
    initialThreadRef: overrides.initialThreadRef ?? null,
    threadRef: overrides.threadRef ?? overrides.initialThreadRef ?? null,
    window:
      overrides.window ??
      ({ close: closeWindow, closed: false, document: { hasFocus: () => false } } as unknown as Window),
    chat: {} as HTMLElement,
    popups: {} as HTMLElement,
    ChatView: (() => null) as unknown as ProjectPopout["ChatView"],
    stopMirroringStyles,
  };
  return { popout, closeWindow, stopMirroringStyles };
}

const originalWindow = globalThis.window;

beforeEach(() => {
  const storage = createMemoryStorage();
  if (typeof globalThis.window === "undefined") {
    vi.stubGlobal("window", {
      localStorage: storage,
      desktopBridge: { revealThreadPopout: vi.fn() },
    });
  } else {
    Object.defineProperty(globalThis.window, "localStorage", {
      configurable: true,
      value: storage,
    });
  }
  useThreadPopoutStore.setState({
    popouts: [],
    projectPopouts: [],
    presets: [],
    pendingRestorePopouts: [],
    citations: {},
    workingKey: null,
    mainZoom: 1,
    zoomByKey: {},
  });
});

afterEach(() => {
  if (typeof originalWindow === "undefined") {
    vi.unstubAllGlobals();
  }
});

describe("formatProjectPopoutLabel", () => {
  const alpha = makeProject("alpha", "Alpha");
  const beta = makeProject("beta", "Beta");
  const gamma = makeProject("gamma", "Gamma");

  it("prefers trimmed customTitle and falls back when blank", () => {
    expect(formatProjectPopoutLabel({ projects: [alpha], customTitle: "  My Space  " })).toBe(
      "My Space",
    );
    expect(formatProjectPopoutLabel({ projects: [alpha], customTitle: "   " })).toBe("Alpha");
  });

  it("formats 0, 1, 2, and 3+ project lists cleanly", () => {
    expect(formatProjectPopoutLabel({ projects: [], customTitle: null })).toBe("Workspace");
    expect(formatProjectPopoutLabel({ projects: [alpha], customTitle: null })).toBe("Alpha");
    expect(formatProjectPopoutLabel({ projects: [alpha, beta], customTitle: null })).toBe(
      "Alpha + Beta",
    );
    expect(formatProjectPopoutLabel({ projects: [alpha, beta, gamma], customTitle: null })).toBe(
      "Alpha + 2",
    );
  });
});

describe("project pop-out workspace state & persistence", () => {
  const alpha = makeProject("alpha", "Alpha");
  const beta = makeProject("beta", "Beta");

  it("adds deduplicated projects, updates title/thread, and persists snapshots", () => {
    const { popout } = makeFakeProjectPopout({ key: "workspace:1", projects: [alpha] });
    useThreadPopoutStore.setState({ projectPopouts: [popout] });

    addProjectToPopout("workspace:1", beta);
    addProjectToPopout("workspace:1", beta);
    setProjectPopoutTitle("workspace:1", "  Core Services ");
    setProjectPopoutActiveThread("workspace:1", makeThreadRef("thread-42"));

    const updated = useThreadPopoutStore.getState().projectPopouts[0];
    expect(updated?.projects.map((p) => p.projectKey)).toEqual(["alpha", "beta"]);
    expect(updated?.customTitle).toBe("Core Services");
    expect(updated?.threadRef?.threadId).toBe("thread-42");

    const stored = JSON.parse(window.localStorage.getItem(ACTIVE_STORAGE_KEY) ?? "[]");
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      id: "win:workspace:1",
      customTitle: "Core Services",
      lastThreadRef: { environmentId: "env-local", threadId: "thread-42" },
    });
    expect(stored[0].projects.map((p: PopoutProjectEntry) => p.projectKey)).toEqual([
      "alpha",
      "beta",
    ]);
  });

  it("closes the pop-out window and clears storage when the last project is removed", () => {
    const { popout, closeWindow, stopMirroringStyles } = makeFakeProjectPopout({
      key: "workspace:2",
      projects: [alpha, beta],
    });
    useThreadPopoutStore.setState({ projectPopouts: [popout], workingKey: "workspace:2" });

    toggleProjectInPopout("workspace:2", beta);
    expect(useThreadPopoutStore.getState().projectPopouts[0]?.projects).toHaveLength(1);
    expect(closeWindow).not.toHaveBeenCalled();

    removeProjectFromPopout("workspace:2", "alpha");
    expect(useThreadPopoutStore.getState().projectPopouts).toHaveLength(0);
    expect(useThreadPopoutStore.getState().workingKey).toBeNull();
    expect(stopMirroringStyles).toHaveBeenCalledTimes(1);
    expect(closeWindow).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(ACTIVE_STORAGE_KEY)).toBeNull();
  });

  it("saves, updates in-place, and deletes workspace presets", () => {
    const { popout } = makeFakeProjectPopout({
      key: "workspace:3",
      projects: [alpha],
      customTitle: "Backend",
    });
    useThreadPopoutStore.setState({ projectPopouts: [popout] });

    const created = saveProjectPopoutAsPreset("workspace:3");
    expect(created).not.toBeNull();
    expect(created?.name).toBe("Backend");
    expect(useThreadPopoutStore.getState().presets).toHaveLength(1);
    expect(useThreadPopoutStore.getState().projectPopouts[0]?.presetId).toBe(created?.id);

    addProjectToPopout("workspace:3", beta);
    setProjectPopoutTitle("workspace:3", "Full Stack");
    const updated = saveProjectPopoutAsPreset("workspace:3");
    expect(updated?.id).toBe(created?.id);
    expect(updated?.name).toBe("Full Stack");
    expect(updated?.projects.map((p) => p.projectKey)).toEqual(["alpha", "beta"]);
    expect(useThreadPopoutStore.getState().presets).toHaveLength(1);

    const persistedPresets = JSON.parse(window.localStorage.getItem(PRESETS_STORAGE_KEY) ?? "[]");
    expect(persistedPresets).toHaveLength(1);
    expect(persistedPresets[0].name).toBe("Full Stack");

    deleteProjectPopoutPreset(created!.id);
    expect(useThreadPopoutStore.getState().presets).toHaveLength(0);
    expect(useThreadPopoutStore.getState().projectPopouts[0]?.presetId).toBeNull();
    expect(window.localStorage.getItem(PRESETS_STORAGE_KEY)).toBeNull();
  });

  it("clamps and persists independent zoom for main and project pop-out windows", () => {
    const { popout } = makeFakeProjectPopout({
      key: "workspace:zoom",
      projects: [beta, alpha],
    });
    useThreadPopoutStore.setState({ projectPopouts: [popout] });

    setMainWindowZoom(1.25);
    setPopoutZoom("workspace:zoom", 99);
    expect(useThreadPopoutStore.getState().mainZoom).toBe(1.25);
    expect(useThreadPopoutStore.getState().zoomByKey["workspace:zoom"]).toBe(POPOUT_ZOOM_MAX);

    stepPopoutZoom("workspace:zoom", -10);
    expect(useThreadPopoutStore.getState().zoomByKey["workspace:zoom"]).toBe(POPOUT_ZOOM_MIN);

    setPopoutZoom("workspace:zoom", Number.NaN);
    expect(useThreadPopoutStore.getState().zoomByKey["workspace:zoom"]).toBe(1);

    setPopoutZoom("workspace:zoom", 1.3);
    const savedZoom = JSON.parse(window.localStorage.getItem(ZOOM_STORAGE_KEY) ?? "{}");
    expect(savedZoom.main).toBe(1.25);
    // Project keys are sorted for stable persistence regardless of order.
    expect(savedZoom["projects:alpha,beta"]).toBe(1.3);

    resetPopoutZoom("workspace:zoom");
    resetMainWindowZoom();
    const afterReset = JSON.parse(window.localStorage.getItem(ZOOM_STORAGE_KEY) ?? "{}");
    expect(afterReset.main).toBe(1);
    expect(afterReset["projects:alpha,beta"]).toBeUndefined();

    closeProjectPopoutByKey("workspace:zoom");
    expect(useThreadPopoutStore.getState().zoomByKey["workspace:zoom"]).toBeUndefined();
  });

  it("preserves persisted project pop-outs in localStorage when closing all pop-outs on shutdown", async () => {
    vi.resetModules();
    const fresh = await import("./threadPopoutStore");
    const { popout, closeWindow, stopMirroringStyles } = makeFakeProjectPopout({
      key: "workspace:shutdown",
      projects: [alpha],
      customTitle: "Keep Me",
    });
    fresh.useThreadPopoutStore.setState({ projectPopouts: [popout] });
    // Trigger initial persistence
    fresh.setProjectPopoutTitle("workspace:shutdown", "Keep Me");
    expect(window.localStorage.getItem(ACTIVE_STORAGE_KEY)).toContain("Keep Me");

    fresh.closeAllThreadPopouts();
    expect(fresh.useThreadPopoutStore.getState().projectPopouts).toHaveLength(0);
    expect(stopMirroringStyles).toHaveBeenCalledTimes(1);
    expect(closeWindow).toHaveBeenCalledTimes(1);
    // Snapshot must remain intact across reload/shutdown!
    const preserved = JSON.parse(window.localStorage.getItem(ACTIVE_STORAGE_KEY) ?? "[]");
    expect(preserved).toHaveLength(1);
    expect(preserved[0].customTitle).toBe("Keep Me");
  });

  it("resolves lastInputThreadPopout for project pop-out windows", async () => {
    vi.resetModules();
    const closeWindow = vi.fn();
    Object.defineProperty(globalThis.window, "close", {
      configurable: true,
      value: closeWindow,
    });
    const fresh = await import("./threadPopoutStore");
    const { popout } = makeFakeProjectPopout({
      key: "workspace:context-menu",
      projects: [alpha],
      window: globalThis.window,
    });
    fresh.useThreadPopoutStore.setState({ projectPopouts: [popout] });

    expect(fresh.lastInputThreadPopout()).toBe(popout);

    fresh.closeProjectPopoutByKey("workspace:context-menu");
    expect(fresh.lastInputThreadPopout()).toBeUndefined();
  });
});
