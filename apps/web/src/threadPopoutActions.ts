import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useNavigate } from "@tanstack/react-router";
import { type M, msg } from "gt-react";

import { toastManager } from "./components/ui/toast";
import { useOwnerWindow } from "./lib/ownerWindow";
import {
  closeThreadPopout,
  openProjectPopout,
  openProjectPopoutPreset,
  openThreadPopout,
  restorePendingProjectPopouts,
  restorePersistedProjectPopouts,
  useThreadPopoutStore,
  type OpenProjectPopoutInput,
  type ProjectPopoutPreset,
} from "./threadPopoutStore";
import { buildThreadRouteParams } from "./threadRoutes";

/** Opens the thread in its own window. A failure leaves the thread where it is and says so. */
export function popOutThread(threadRef: ScopedThreadRef, m: M): void {
  const reportFailure = (error?: unknown) => {
    toastManager.add({
      type: "error",
      title: m(msg("Could not open the thread window")),
      ...(error instanceof Error ? { description: error.message } : {}),
    });
  };
  void openThreadPopout(threadRef, () => import("./components/threadPopoutChat")).then((opened) => {
    if (!opened) reportFailure();
  }, reportFailure);
}

/** Opens a project workspace in its own window. */
export function popOutProject(input: OpenProjectPopoutInput, m: M): void {
  const reportFailure = (error?: unknown) => {
    toastManager.add({
      type: "error",
      title: m(msg("Could not open the thread window")),
      ...(error instanceof Error ? { description: error.message } : {}),
    });
  };
  void openProjectPopout(input, () => import("./components/threadPopoutChat")).then((opened) => {
    if (!opened) reportFailure();
  }, reportFailure);
}

/** Opens (or focuses) a saved multi-project workspace preset. */
export function openWorkspacePreset(preset: ProjectPopoutPreset, m?: M): void {
  void openProjectPopoutPreset(preset, () => import("./components/threadPopoutChat")).then(
    (opened) => {
      if (!opened && m) {
        toastManager.add({
          type: "error",
          title: m(msg("Could not open the thread window")),
        });
      }
    },
  );
}

/** Auto-restores project workspace pop-out windows persisted from the previous session. */
export function autoRestoreWorkspacePopouts(): void {
  void restorePersistedProjectPopouts(() => import("./components/threadPopoutChat"));
}

/** Retries restoring any persisted workspace pop-outs that did not auto-open. */
export function retryRestoreWorkspacePopouts(): void {
  void restorePendingProjectPopouts(() => import("./components/threadPopoutChat"));
}

/**
 * For the chat a thread pop-out shows: closes the window and shows its thread in the main window,
 * which comes to the front. Null in the main window, which has nowhere to return to.
 */
export function useReturnToMainWindow(): (() => void) | null {
  const view = useOwnerWindow();
  // In a pop-out this is the pop-out's router, which brings the main window forward.
  const navigate = useNavigate();
  const threadRef = useThreadPopoutStore(
    (state) => state.popouts.find((popout) => popout.window === view)?.threadRef,
  );
  if (threadRef === undefined) return null;
  return () => {
    closeThreadPopout(threadRef);
    void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(threadRef) });
  };
}
