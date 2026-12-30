import { APP_DISPLAY_NAME } from "~/branding";
import { useBroadcastMode } from "~/hooks/useBroadcastMode";
import { getLocalStorageItem, removeLocalStorageItem } from "~/hooks/useLocalStorage";
import { useClientSettings, useEnvironmentIdentificationMode } from "~/hooks/useSettings";
import { ThreadRouteTargetOverrideProvider } from "~/hooks/useThreadRouteTarget";
import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { type NavigateOptions, RouterContextProvider, useRouter } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { PlusIcon } from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";

import { ComposerHandleContext } from "../composerHandleContext";
import { type DraftId, useComposerDraftStore } from "../composerDraftStore";
import { isElectron } from "../env";
import { createNewThreadHandler } from "../hooks/useHandleNewThread";
import { OwnerWindowContext } from "../lib/ownerWindow";
import { cn, isMacPlatform } from "../lib/utils";
import { workspaceAreaProps } from "../lib/workspaceFocus";
import { usePanelAnimationSettings } from "../panelAnimations";
import type { AppRouter } from "../router";
import { readThreadShell, useQuietThreadShell, useThreadShells } from "../state/entities";
import { environmentThreadShells } from "../state/threads";
import { isThreadRoutePathname, type ThreadRouteTarget } from "../threadRoutes";
import {
  formatProjectPopoutLabel,
  revealThreadPopout,
  setProjectPopoutActiveThread,
  useThreadPopoutStore,
  type PopoutProjectEntry,
  type ProjectPopout,
} from "../threadPopoutStore";
import type { ChatComposerHandle } from "./chat/ChatComposer";
import { ConfirmDialogHost } from "./ConfirmDialogHost";
import { QuitHoldOverlay } from "./QuitHoldOverlay";
import ThreadSidebar from "./Sidebar";
import { SidebarBrandWidthProbe } from "./sidebar/SidebarChrome";
import { IsolatedAgentTreesProvider } from "./sidebar/SidebarNestedSubagents";
import type { SidebarRouteReveal } from "./sidebar/routeReveal";
import { useSidebarStageBackdropVariant } from "./SidebarStageBackdrop";
import {
  clampThreadSidebarWidth,
  resolveInitialThreadSidebarWidth,
  resolveThreadSidebarMaximumWidth,
  resolveThreadSidebarMinimumWidth,
  THREAD_MAIN_CONTENT_MIN_WIDTH,
  THREAD_SIDEBAR_WIDTH_STORAGE_KEY,
} from "./threadSidebarWidth";
import { Button } from "./ui/button";
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "./ui/empty";
import { PortalContainerContext } from "./ui/portal-container";
import { SharedTooltipProvider, SharedTooltipTrigger } from "./ui/shared-tooltip";
import {
  Sidebar,
  SidebarInset,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
  useSidebarVisibility,
} from "./ui/sidebar";

const MACOS_TRAFFIC_LIGHTS_LEFT_INSET = "var(--desktop-window-controls-inset, 90px)";

function buildMemberSet(projects: ReadonlyArray<PopoutProjectEntry>): Set<string> {
  const set = new Set<string>();
  for (const project of projects) {
    for (const ref of project.memberProjectRefs) {
      set.add(`${ref.environmentId}:${ref.projectId}`);
    }
  }
  return set;
}

function matchesMemberProjects(
  memberSet: ReadonlySet<string>,
  environmentId: string,
  projectId: string,
): boolean {
  return memberSet.has(`${environmentId}:${projectId}`);
}

function parseDraftPathname(pathname: string): DraftId | null {
  const parts = pathname.replace(/\/$/, "").split("/");
  if (parts.length !== 3 || parts[0] !== "" || parts[1] !== "draft" || !parts[2]) return null;
  try {
    return decodeURIComponent(parts[2]) as DraftId;
  } catch {
    return null;
  }
}

function parseServerThreadPathname(pathname: string): ScopedThreadRef | null {
  const parts = pathname.replace(/\/$/, "").split("/");
  if (parts.length !== 3 || parts[0] !== "" || !parts[1] || !parts[2]) return null;
  if (parts[1] === "draft" || parts[1] === "settings") return null;
  try {
    return scopeThreadRef(
      decodeURIComponent(parts[1]) as EnvironmentId,
      decodeURIComponent(parts[2]) as ThreadId,
    );
  } catch {
    return null;
  }
}

function createProjectPopoutRouter(
  router: AppRouter,
  popoutKey: string,
  onSelectTarget: (target: ThreadRouteTarget) => void,
): AppRouter {
  const readLiveMemberSet = (): Set<string> => {
    const current = useThreadPopoutStore
      .getState()
      .projectPopouts.find((entry) => entry.key === popoutKey);
    return current ? buildMemberSet(current.projects) : new Set();
  };

  const navigate = (options: NavigateOptions) => {
    const location = router.buildLocation(options);
    const memberSet = readLiveMemberSet();
    const draftId = parseDraftPathname(location.pathname);
    if (draftId !== null) {
      const draft = useComposerDraftStore.getState().getDraftSession(draftId);
      if (
        draft === null ||
        matchesMemberProjects(memberSet, draft.environmentId, draft.projectId)
      ) {
        onSelectTarget({ kind: "draft", draftId });
        return Promise.resolve();
      }
    }

    const threadRef = parseServerThreadPathname(location.pathname);
    if (threadRef !== null) {
      const poppedOut = useThreadPopoutStore
        .getState()
        .popouts.find((popout) => isThreadRoutePathname(location.pathname, popout.threadRef));
      if (poppedOut !== undefined) {
        revealThreadPopout(poppedOut.threadRef);
        return Promise.resolve();
      }
      const shell = readThreadShell(threadRef);
      const draftByRef = useComposerDraftStore.getState().getDraftThreadByRef(threadRef);
      const belongsToWorkspace =
        (shell !== null &&
          matchesMemberProjects(memberSet, shell.environmentId, shell.projectId)) ||
        (draftByRef !== null &&
          matchesMemberProjects(memberSet, draftByRef.environmentId, draftByRef.projectId));
      if (belongsToWorkspace) {
        onSelectTarget({ kind: "server", threadRef });
        return Promise.resolve();
      }
    }

    void window.desktopBridge?.revealWindow();
    return router.navigate(options);
  };
  return Object.create(router, { navigate: { value: navigate } });
}

function readInitialThreadSidebarWidth(): number {
  try {
    return resolveInitialThreadSidebarWidth(
      getLocalStorageItem(THREAD_SIDEBAR_WIDTH_STORAGE_KEY, Schema.Finite),
    );
  } catch {
    return resolveInitialThreadSidebarWidth(null);
  }
}

function usePopoutViewportWidth(view: Window): number {
  return useSyncExternalStore(
    (onChange) => {
      view.addEventListener("resize", onChange);
      return () => view.removeEventListener("resize", onChange);
    },
    () => view.innerWidth,
  );
}

function usePopoutWindowFullscreen(view: Window): boolean {
  const [fullscreen, setFullscreen] = useState(() =>
    view.document.body.hasAttribute("data-window-fullscreen"),
  );
  useEffect(() => {
    const sync = () => setFullscreen(view.document.body.hasAttribute("data-window-fullscreen"));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(view.document.body, {
      attributes: true,
      attributeFilter: ["data-window-fullscreen"],
    });
    return () => observer.disconnect();
  }, [view]);
  return fullscreen;
}

function compareProjectThreads(a: EnvironmentThreadShell, b: EnvironmentThreadShell): number {
  const aPinned = a.pinnedAt != null ? 1 : 0;
  const bPinned = b.pinnedAt != null ? 1 : 0;
  if (aPinned !== bPinned) return bPinned - aPinned;
  const aTime = Date.parse(resolveThreadActivityTimestamp(a) ?? a.createdAt) || 0;
  const bTime = Date.parse(resolveThreadActivityTimestamp(b) ?? b.createdAt) || 0;
  return bTime - aTime;
}

function PopoutSidebarControl() {
  const gt = useGT();
  const isSidebarVisible = useSidebarVisibility();
  const environmentIdentificationMode = useEnvironmentIdentificationMode();
  const stageBackdropVariant = useSidebarStageBackdropVariant(environmentIdentificationMode);
  return (
    <div
      className="pointer-events-none fixed left-[var(--workspace-controls-left)] top-[var(--workspace-controls-top)] z-50 flex h-[var(--workspace-topbar-height)] items-center"
      data-sidebar-control=""
    >
      <SharedTooltipTrigger
        render={
          <SidebarTrigger
            variant={isSidebarVisible && stageBackdropVariant ? "media-navigation" : "ghost"}
            className={cn(
              "pointer-events-auto",
              isSidebarVisible && stageBackdropVariant && "relative top-auto translate-y-0",
            )}
            aria-label={gt`Toggle main sidebar`}
          />
        }
        label={gt`Toggle main sidebar`}
        side="bottom"
      />
    </div>
  );
}

function PopoutSidebarInset({ children }: { readonly children: ReactNode }) {
  const { open, isMobile } = useSidebar();
  const sidebarExpanded = open && !isMobile;
  return (
    <SidebarInset
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
      style={
        {
          // Keep ChatView's titlebar padding identical to the main window whether the
          // pop-out's left sidebar is expanded or collapsed.
          "--desktop-window-controls-inset": sidebarExpanded
            ? "0.75rem"
            : "var(--workspace-titlebar-content-left)",
        } as CSSProperties
      }
    >
      {children}
    </SidebarInset>
  );
}

export function ProjectPopoutWindow({
  popout,
  startPopoutWindow,
}: {
  readonly popout: ProjectPopout;
  readonly startPopoutWindow: (view: Window, popoutKey?: string) => () => void;
}) {
  const gt = useGT();
  const router = useRouter();
  const { ChatView } = popout;
  const sidebarArea = workspaceAreaProps("sidebar", 0, gt`Threads`);
  const [sidebarRouteReveal] = useState<SidebarRouteReveal>(() => ({
    observedKey: null,
    pendingKey: null,
  }));

  const memberSet = useMemo(() => buildMemberSet(popout.projects), [popout.projects]);

  const [selectedTarget, setSelectedTarget] = useState<ThreadRouteTarget | null>(() =>
    popout.initialThreadRef ? { kind: "server", threadRef: popout.initialThreadRef } : null,
  );
  const [popoutRouter] = useState(() =>
    createProjectPopoutRouter(router, popout.key, (nextTarget) => setSelectedTarget(nextTarget)),
  );
  const handleNewThread = useMemo(() => createNewThreadHandler(popoutRouter), [popoutRouter]);

  const allShells = useThreadShells();
  const hiddenKeys = useAtomValue(environmentThreadShells.hiddenThreadKeysAtom);

  const fallbackThread = useMemo(() => {
    const active: EnvironmentThreadShell[] = [];
    const settled: EnvironmentThreadShell[] = [];
    for (const shell of allShells) {
      if (!matchesMemberProjects(memberSet, shell.environmentId, shell.projectId)) continue;
      if (shell.deletedAt != null || shell.archivedAt != null) continue;
      if (shell.lineage.sideChat === true || shell.lineage.relationshipToParent === "subagent") {
        continue;
      }
      if (hiddenKeys.has(threadKey({ environmentId: shell.environmentId, threadId: shell.id }))) {
        continue;
      }
      if (shell.settledOverride === "settled") settled.push(shell);
      else active.push(shell);
    }
    active.sort(compareProjectThreads);
    settled.sort(compareProjectThreads);
    return active[0] ?? settled[0] ?? null;
  }, [allShells, hiddenKeys, memberSet]);

  const draftId = selectedTarget?.kind === "draft" ? selectedTarget.draftId : null;
  const draftSession = useComposerDraftStore((store) =>
    draftId === null ? null : store.getDraftSession(draftId),
  );
  const draftRedirect = useComposerDraftStore((store) =>
    draftId === null ? null : store.getPromotedDraftRedirect(draftId),
  );
  const serverThreadRef = selectedTarget?.kind === "server" ? selectedTarget.threadRef : null;
  const selectedServerShell = useQuietThreadShell(serverThreadRef);

  const [handoffKey, setHandoffKey] = useState<{ threadKey: string; key: string } | null>(null);
  const nextHandoffKey =
    draftId !== null && draftSession === null && draftRedirect
      ? handoffKey?.key === draftId
        ? handoffKey
        : { threadKey: scopedThreadKey(draftRedirect), key: draftId }
      : serverThreadRef && handoffKey?.threadKey === scopedThreadKey(serverThreadRef)
        ? handoffKey
        : null;
  if (nextHandoffKey !== handoffKey) {
    setHandoffKey(nextHandoffKey);
  }

  // Promote draft selection to its server thread once sent.
  useEffect(() => {
    if (draftId !== null && draftSession === null && draftRedirect) {
      setSelectedTarget({ kind: "server", threadRef: draftRedirect });
    }
  }, [draftId, draftSession, draftRedirect]);

  // Auto-select a thread when empty or when the selected thread's project was removed.
  useEffect(() => {
    if (selectedTarget === null) {
      if (fallbackThread) {
        setSelectedTarget({
          kind: "server",
          threadRef: scopeThreadRef(fallbackThread.environmentId, fallbackThread.id),
        });
      }
      return;
    }
    if (selectedTarget.kind === "server") {
      const stillInWorkspace =
        selectedServerShell !== null &&
        matchesMemberProjects(
          memberSet,
          selectedServerShell.environmentId,
          selectedServerShell.projectId,
        );
      const pendingDraft = useComposerDraftStore
        .getState()
        .getDraftThreadByRef(selectedTarget.threadRef);
      const draftInWorkspace =
        pendingDraft !== null &&
        matchesMemberProjects(memberSet, pendingDraft.environmentId, pendingDraft.projectId);
      if (!stillInWorkspace && !draftInWorkspace) {
        if (fallbackThread) {
          setSelectedTarget({
            kind: "server",
            threadRef: scopeThreadRef(fallbackThread.environmentId, fallbackThread.id),
          });
        } else {
          setSelectedTarget(null);
        }
      }
    }
  }, [selectedTarget, selectedServerShell, memberSet, fallbackThread]);

  useEffect(
    () => startPopoutWindow(popout.window, popout.key),
    [popout.window, popout.key, startPopoutWindow],
  );

  const activeMainRef: ScopedThreadRef | null =
    selectedTarget?.kind === "server" ? selectedTarget.threadRef : (draftRedirect ?? null);

  useEffect(() => {
    setProjectPopoutActiveThread(popout.key, activeMainRef);
  }, [popout.key, activeMainRef]);

  const panelAnimations = usePanelAnimationSettings();
  const broadcasting = useBroadcastMode(popout.window);
  const composerRef = useRef<ChatComposerHandle | null>(null);

  const [sidebarWidth, setSidebarWidth] = useState(readInitialThreadSidebarWidth);
  const viewportWidth = usePopoutViewportWidth(popout.window);
  const [brandWidth, setBrandWidth] = useState(0);
  const interfaceFontSize = useClientSettings((settings) => settings.fontSizeInterface);
  const sidebarMinimumWidth = resolveThreadSidebarMinimumWidth(brandWidth, interfaceFontSize);
  const sidebarMaximumWidth = resolveThreadSidebarMaximumWidth(viewportWidth, sidebarMinimumWidth);
  const resetSidebarWidth = () => {
    try {
      removeLocalStorageItem(THREAD_SIDEBAR_WIDTH_STORAGE_KEY);
    } catch {
      // ignore
    }
    setSidebarWidth(resolveInitialThreadSidebarWidth(null));
  };

  const isMacosDesktop = isElectron && isMacPlatform(navigator.platform);
  const isWindowFullscreen = usePopoutWindowFullscreen(popout.window);
  const windowControlsInsetStyle = (
    isMacosDesktop && !isWindowFullscreen
      ? { "--workspace-controls-left": MACOS_TRAFFIC_LIGHTS_LEFT_INSET }
      : {}
  ) as CSSProperties;
  const sidebarProviderStyle = {
    "--sidebar-width": `${clampThreadSidebarWidth(sidebarWidth, sidebarMinimumWidth, sidebarMaximumWidth)}px`,
    "--panel-animation-duration": `${panelAnimations.durationMs}ms`,
    ...windowControlsInsetStyle,
  } as CSSProperties;

  const isZh = gt`Copy path` === "复制路径";
  const workspaceLabel = formatProjectPopoutLabel(popout);
  const windowTitle = broadcasting
    ? APP_DISPLAY_NAME
    : selectedServerShell
      ? `${workspaceLabel} — ${selectedServerShell.title}`
      : workspaceLabel;

  let chatPane: ReactNode;
  if (selectedTarget?.kind === "draft" && draftSession) {
    chatPane = (
      <ChatView
        key={selectedTarget.draftId}
        draftId={selectedTarget.draftId}
        environmentId={draftSession.environmentId}
        threadId={draftSession.threadId}
        routeKind="draft"
      />
    );
  } else if (selectedTarget?.kind === "draft" && draftRedirect) {
    chatPane = (
      <ChatView
        key={selectedTarget.draftId}
        environmentId={draftRedirect.environmentId}
        threadId={draftRedirect.threadId}
        routeKind="server"
      />
    );
  } else if (selectedTarget?.kind === "server") {
    chatPane = (
      <ChatView
        key={nextHandoffKey?.key}
        environmentId={selectedTarget.threadRef.environmentId}
        threadId={selectedTarget.threadRef.threadId}
        routeKind="server"
      />
    );
  } else {
    const firstProjectRef = popout.projects[0]?.defaultProjectRef;
    chatPane = (
      <Empty className="flex-1">
        <EmptyHeader>
          <EmptyTitle>
            {isZh ? `${workspaceLabel} 暂无会话` : `No threads in ${workspaceLabel}`}
          </EmptyTitle>
        </EmptyHeader>
        {firstProjectRef ? (
          <EmptyContent className="flex-row justify-center">
            <Button size="sm" onClick={() => void handleNewThread(firstProjectRef)}>
              <PlusIcon className="size-3.5" />
              {gt`New thread`}
            </Button>
          </EmptyContent>
        ) : null}
      </Empty>
    );
  }

  return createPortal(
    <div
      className="flex h-dvh min-h-0 flex-col bg-background text-foreground"
      data-panel-animations={panelAnimations.active ? "true" : "false"}
      style={{ "--panel-animation-duration": `${panelAnimations.durationMs}ms` } as CSSProperties}
    >
      <title>{windowTitle}</title>
      <RouterContextProvider router={popoutRouter}>
        <OwnerWindowContext value={popout.window}>
          <PortalContainerContext value={popout.popups}>
            <ThreadRouteTargetOverrideProvider value={selectedTarget}>
              <ConfirmDialogHost />
              <SharedTooltipProvider>
                <ComposerHandleContext value={composerRef}>
                  <SidebarProvider
                    className="h-dvh! min-h-0!"
                    defaultOpen
                    data-panel-animations={panelAnimations.active ? "true" : "false"}
                    data-window-fullscreen={isWindowFullscreen ? "" : undefined}
                    style={sidebarProviderStyle}
                  >
                    <SidebarBrandWidthProbe
                      isElectron={isElectron}
                      onWidthChange={setBrandWidth}
                    />
                    <Sidebar
                      side="left"
                      collapsible="offcanvas"
                      data-app-sidebar=""
                      {...sidebarArea}
                      role="navigation"
                      aria-label={gt`Threads`}
                      resizable={{
                        collapseOnResize: true,
                        maxWidth: sidebarMaximumWidth,
                        minWidth: sidebarMinimumWidth,
                        shouldAcceptWidth: ({ currentWidth, nextWidth, wrapper }) =>
                          nextWidth <= currentWidth ||
                          wrapper.clientWidth - nextWidth >= THREAD_MAIN_CONTENT_MIN_WIDTH,
                        storageKey: THREAD_SIDEBAR_WIDTH_STORAGE_KEY,
                        onResize: setSidebarWidth,
                      }}
                      style={windowControlsInsetStyle}
                    >
                      <IsolatedAgentTreesProvider>
                        <ThreadSidebar routeReveal={sidebarRouteReveal} popoutWorkspace={popout} />
                      </IsolatedAgentTreesProvider>
                      <SidebarRail onDoubleClick={resetSidebarWidth} />
                    </Sidebar>
                    <PopoutSidebarInset>{chatPane}</PopoutSidebarInset>
                    <PopoutSidebarControl />
                  </SidebarProvider>
                </ComposerHandleContext>
              </SharedTooltipProvider>
            </ThreadRouteTargetOverrideProvider>
          </PortalContainerContext>
        </OwnerWindowContext>
      </RouterContextProvider>
      <QuitHoldOverlay />
    </div>,
    popout.chat,
  );
}
