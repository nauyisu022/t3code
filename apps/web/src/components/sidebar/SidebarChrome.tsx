import {
  AppWindowIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  BookmarkCheckIcon,
  BookmarkIcon,
  ChartNoAxesColumnIcon,
  ChevronDownIcon,
  CircleCheckIcon,
  RotateCcwIcon,
  MinusIcon,
  PlusIcon,
  SettingsIcon,
  Trash2Icon,
  GiftIcon,
  XIcon,
} from "lucide-react";
import { memo, type ReactNode, useMemo, useState, useSyncExternalStore } from "react";
import { T, useGT, useMessages } from "gt-react";
import { Link, useLocation, useNavigate, useRouter } from "@tanstack/react-router";

import { useAtomValue } from "@effect/atom-react";
import { secondTick, toServerClock } from "@t3tools/client-runtime/clock";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { formatCompactRelativeTime } from "@t3tools/client-runtime/relative-time";
import {
  formatWorkingDurationLabel,
  workingDurationShownMs,
} from "@t3tools/client-runtime/state/models";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useEnvironmentIdentificationMode } from "../../hooks/useSettings";
import { useHiddenNavigationEntries } from "../../hooks/useHiddenNavigationEntries";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useThreadRouteTarget } from "../../hooks/useThreadRouteTarget";
import { isHomeDraftOpen } from "../../homeDraft";
import { shortcutLabelForCommand } from "../../keybindings";
import { resolveThreadOpenRoute } from "../../lib/sideChatPane";
import {
  navigateHistory,
  useCanNavigateHistory,
  type HistoryDirection,
} from "../../navigationHistory";
import { useProjects, useThreadShells } from "../../state/entities";
import { useUiStateStore } from "../../uiStateStore";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { visibleClock } from "~/lib/visibleClock";
import { resolveThreadLastVisitedAt, resolveWorkingStartedAt } from "../Sidebar.logic";
import { hasMcpFailuresAtom } from "../../state/presentation";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { useWrappedUnopened } from "../../state/wrappedNotice";
import {
  openWorkspacePreset,
  retryRestoreWorkspacePopouts,
} from "../../threadPopoutActions";
import {
  closeProjectPopoutByKey,
  deleteProjectPopoutPreset,
  dismissPendingRestorePopouts,
  formatProjectPopoutLabel,
  revealProjectPopoutByKey,
  saveProjectPopoutAsPreset,
  POPOUT_ZOOM_MAX,
  POPOUT_ZOOM_MIN,
  POPOUT_ZOOM_STEP,
  resetMainWindowZoom,
  resetPopoutZoom,
  setProjectPopoutTitle,
  stepPopoutZoom,
  threadPopoutsSupported,
  useMainWindowZoom,
  usePopoutZoom,
  useThreadPopoutStore,
  type ProjectPopout,
} from "../../threadPopoutStore";
import { buildThreadRouteParams } from "../../threadRoutes";
import { cn } from "../../lib/utils";
import { useIssuesSupported, usePullRequestsSupported } from "../../state/environments";
import { T3Wordmark } from "../T3Wordmark";
import {
  resolveEnvironmentIdentificationPillLabel,
  resolveSidebarStageBackdropVariant,
  SidebarStageBackdrop,
  useEnvironmentStageLabel,
} from "../SidebarStageBackdrop";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemDetail,
  MenuPopup,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../ui/menu";
import { toastManager } from "../ui/toast";
import {
  SidebarFooter,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
  useSidebarMobile,
} from "../ui/sidebar";
import { readPullRequestListPreferences } from "../pullRequest/pullRequestListPreferences";
import { readIssueListPreferences } from "../issue/issueListPreferences";
import { IssueGlyph } from "../issue/issuePresentation";
import { isSidebarUtilityPage, useNavigateToMainApp } from "./mainAppLocation";
import { SidebarThreadUndoNotice } from "./SidebarThreadUndoNotice";
import { SidebarHostPressureWarning } from "./SidebarHostPressureWarning";
import { SidebarProviderUpdatePill } from "./SidebarProviderUpdatePill";
import { SidebarUpdateArchitectureWarning, SidebarUpdatePill } from "./SidebarUpdatePill";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { observeResize } from "~/lib/observeResize";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export const SidebarChromeHeader = memo(function SidebarChromeHeader({
  isElectron,
  popoutWorkspace,
}: {
  isElectron: boolean;
  popoutWorkspace?: ProjectPopout | undefined;
}) {
  const stageLabel = useEnvironmentStageLabel();
  const environmentIdentificationMode = useEnvironmentIdentificationMode();
  const gt = useGT();
  const backdropVariant = resolveSidebarStageBackdropVariant(
    stageLabel,
    environmentIdentificationMode,
  );
  const pillLabel =
    environmentIdentificationMode === "pill"
      ? resolveEnvironmentIdentificationPillLabel(stageLabel)
      : null;

  return (
    <div
      className={cn(
        "relative flex h-[var(--workspace-topbar-height)] shrink-0 flex-row items-center gap-2 pr-3",
        isElectron && "drag-region",
      )}
    >
      {backdropVariant ? <SidebarStageBackdrop variant={backdropVariant} /> : null}
      <div className="relative top-[calc(var(--workspace-controls-top)-env(safe-area-inset-top))] z-10 ml-[calc(var(--workspace-controls-left)-env(safe-area-inset-left))] flex shrink-0 items-center md:hidden">
        <SidebarTrigger
          variant={backdropVariant ? "media-navigation" : "ghost"}
          className="relative top-auto translate-y-0"
          aria-label={gt`Toggle main sidebar`}
        />
      </div>
      <div className="relative z-10 flex h-8 min-w-0 flex-1 flex-wrap content-start items-center gap-x-2 overflow-hidden py-0.5">
        <div
          className={cn(
            "flex min-w-0 items-center gap-1",
            popoutWorkspace ? "flex-1" : "shrink-0",
          )}
        >
          {popoutWorkspace ? (
            <PopoutWorkspaceBrand
              popout={popoutWorkspace}
              onBackdrop={backdropVariant !== null}
            />
          ) : (
            <SidebarBrand onBackdrop={backdropVariant !== null} />
          )}
          {isElectron && !popoutWorkspace ? (
            <div className="hidden items-center md:flex">
              <HistoryNavigationButton direction="back" onBackdrop={backdropVariant !== null} />
              <HistoryNavigationButton direction="forward" onBackdrop={backdropVariant !== null} />
            </div>
          ) : null}
        </div>
        {pillLabel && !popoutWorkspace ? (
          <div className="ml-1 flex h-7 items-center">
            <Badge data-environment-identification="pill" size="sm" variant="secondary">
              {pillLabel}
            </Badge>
          </div>
        ) : null}
      </div>
    </div>
  );
});

function FocusTrayElapsed({
  environmentId,
  startedAt,
}: {
  environmentId: EnvironmentId;
  startedAt: string | null;
}) {
  const startedMs = startedAt !== null ? Date.parse(startedAt) : Number.NaN;
  const messages = useMessages();
  const clock = visibleClock(secondTick, useOwnerWindow());
  const readShownMs = () =>
    Number.isNaN(startedMs)
      ? 0
      : workingDurationShownMs(toServerClock(environmentId, secondTick.getSnapshot()) - startedMs);
  const shownMs = useSyncExternalStore(clock.subscribe, readShownMs, readShownMs);
  if (Number.isNaN(startedMs)) return null;
  return (
    <span className="shrink-0 font-mono text-[0.6875rem] tabular-nums text-info-foreground">
      {formatWorkingDurationLabel(shownMs, messages)}
    </span>
  );
}

/**
 * Dynamic active-task focus tray (Scheme 2). Renders directly below the search bar only when
 * threads are running or need attention, and collapses cleanly to 0px while idle.
 */
export function SidebarStatusStrip({
  totalCount: _totalCount,
  memberProjectKeys,
  popoutWorkspace: _popoutWorkspace,
}: {
  totalCount: number;
  memberProjectKeys?: ReadonlySet<string> | undefined;
  popoutWorkspace?: ProjectPopout | undefined;
}) {
  const gt = useGT();
  const isZh = gt`Copy path` === "复制路径";
  const navigate = useNavigate();
  const route = useThreadRouteTarget();
  const shells = useThreadShells();
  const projects = useProjects();
  const messages = useMessages();
  const nowMinute = useNowMinute();
  const nowMs = Date.parse(`${nowMinute}:00.000Z`);
  const localLastVisitedAtById = useUiStateStore((state) => state.threadLastVisitedAtById);
  const [collapsed, setCollapsed] = useState(false);

  const projectLabelByKey = useMemo(() => {
    const map = new Map<string, string>();
    const noProjectLabel = gt`No project`;
    for (const project of projects) {
      map.set(
        `${project.environmentId}:${project.id}`,
        project.isScratch ? noProjectLabel : project.title,
      );
    }
    return map;
  }, [projects, gt]);

  const running: Array<(typeof shells)[number]> = [];
  const needsYou: Array<(typeof shells)[number]> = [];
  const unreadDone: Array<(typeof shells)[number]> = [];
  for (const shell of shells) {
    if (shell.archivedAt !== null || shell.settledOverride === "settled") continue;
    if (
      memberProjectKeys !== undefined &&
      !memberProjectKeys.has(`${shell.environmentId}:${shell.projectId}`)
    ) {
      continue;
    }
    const lastVisitedAt = resolveThreadLastVisitedAt(
      shell.lastVisitedAt,
      localLastVisitedAtById[scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id))],
    );
    const row = { ...shell, lastVisitedAt };
    const status = resolveThreadListRowStatus(row);
    if (status === "preparing" || status === "working") {
      running.push(shell);
    } else if (
      status === "approval" ||
      status === "input" ||
      status === "action" ||
      status === "request"
    ) {
      needsYou.push(shell);
    } else if (status === "ready" && hasUnseenCompletion(row)) {
      unreadDone.push(shell);
    }
  }

  const activityMs = (shell: (typeof shells)[number]) =>
    Date.parse(resolveThreadActivityTimestamp(shell) ?? shell.updatedAt ?? shell.createdAt) || 0;
  needsYou.sort((a, b) => activityMs(b) - activityMs(a));
  unreadDone.sort((a, b) => activityMs(b) - activityMs(a));
  running.sort((a, b) => activityMs(b) - activityMs(a));

  const totalActive = needsYou.length + running.length + unreadDone.length;
  if (totalActive === 0) return null;

  const currentId = route?.kind === "server" ? route.threadRef.threadId : null;
  const openShell = (shell: (typeof shells)[number]) => {
    const ref = scopeThreadRef(shell.environmentId, shell.id);
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(resolveThreadOpenRoute(ref, shell.source, false)),
    });
  };

  const needsYouLabel = gt`Needs you`;
  const doneLabel = isZh ? "已完成" : gt`Done`;
  const headingLabel = isZh ? `活跃任务 · ${totalActive}` : `Active · ${totalActive}`;

  return (
    <div className="am-focus-tray mt-1 flex flex-col gap-1 rounded-lg p-2 text-xs">
      <button
        type="button"
        aria-expanded={!collapsed}
        onClick={() => setCollapsed((prev) => !prev)}
        className="flex h-5 w-full shrink-0 cursor-pointer items-center gap-1.5 rounded px-1 text-left outline-none hover:bg-sidebar-row-hover/60 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span
          aria-hidden
          className={cn(
            "size-1.5 shrink-0 rounded-full",
            needsYou.length > 0
              ? "bg-warning-foreground"
              : running.length > 0
                ? "bg-info-foreground am-pulse-dot"
                : "bg-success-foreground",
          )}
        />
        <span
          className={cn(
            "text-[0.6875rem] font-semibold tracking-[0.01em] tabular-nums",
            running.length > 0 || needsYou.length > 0
              ? "text-info-foreground"
              : "text-success-foreground",
          )}
        >
          {headingLabel}
        </span>
        {needsYou.length > 0 ? (
          <span className="text-[0.6875rem] font-medium text-warning-foreground tabular-nums">
            · {needsYouLabel} {needsYou.length}
          </span>
        ) : null}
        {unreadDone.length > 0 && (running.length > 0 || needsYou.length > 0) ? (
          <span className="text-[0.6875rem] font-medium text-success-foreground tabular-nums">
            · {doneLabel} {unreadDone.length}
          </span>
        ) : null}
        <ChevronDownIcon
          aria-hidden
          className={cn(
            "ml-auto size-3 shrink-0 text-sidebar-muted-foreground transition-transform",
            collapsed && "-rotate-90",
          )}
        />
      </button>

      {!collapsed ? (
        <div className="flex max-h-56 flex-col gap-1 overflow-y-auto pt-0.5">
          {needsYou.map((shell) => {
            const key = `${shell.environmentId}:${shell.id}`;
            const projectName = projectLabelByKey.get(`${shell.environmentId}:${shell.projectId}`);
            const isActive = currentId === shell.id;
            return (
              <button
                key={key}
                type="button"
                onClick={() => openShell(shell)}
                className={cn(
                  "am-focus-tray-item flex h-7 w-full min-w-0 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  isActive && "am-focus-tray-item-active",
                )}
              >
                <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-warning-foreground" />
                {projectName ? (
                  <span
                    title={projectName}
                    className="am-focus-tray-proj max-w-22 shrink-0 truncate rounded px-1.5 py-0.5 text-[0.65625rem] leading-none font-medium text-sidebar-muted-foreground"
                  >
                    {projectName}
                  </span>
                ) : null}
                <span className="min-w-0 flex-1 truncate text-xs font-medium text-sidebar-foreground">
                  {shell.title}
                </span>
                <span className="shrink-0 text-[0.6875rem] font-medium text-warning-foreground">
                  {needsYouLabel}
                </span>
              </button>
            );
          })}
          {unreadDone.map((shell) => {
            const key = `${shell.environmentId}:${shell.id}`;
            const projectName = projectLabelByKey.get(`${shell.environmentId}:${shell.projectId}`);
            const isActive = currentId === shell.id;
            const completedAt = resolveThreadActivityTimestamp(shell) ?? shell.updatedAt;
            const timeText = completedAt
              ? formatCompactRelativeTime(completedAt, messages, nowMs)
              : doneLabel;
            return (
              <button
                key={key}
                type="button"
                onClick={() => openShell(shell)}
                className={cn(
                  "am-focus-tray-item flex h-7 w-full min-w-0 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  isActive && "am-focus-tray-item-active",
                )}
              >
                <CircleCheckIcon
                  aria-hidden
                  className="size-3 shrink-0 text-success-foreground"
                />
                {projectName ? (
                  <span
                    title={projectName}
                    className="am-focus-tray-proj max-w-22 shrink-0 truncate rounded px-1.5 py-0.5 text-[0.65625rem] leading-none font-medium text-sidebar-muted-foreground"
                  >
                    {projectName}
                  </span>
                ) : null}
                <span className="min-w-0 flex-1 truncate text-xs font-medium text-sidebar-foreground">
                  {shell.title}
                </span>
                <span
                  title={doneLabel}
                  className="shrink-0 text-[0.6875rem] font-medium tabular-nums text-success-foreground"
                >
                  {timeText}
                </span>
              </button>
            );
          })}
          {running.map((shell) => {
            const key = `${shell.environmentId}:${shell.id}`;
            const projectName = projectLabelByKey.get(`${shell.environmentId}:${shell.projectId}`);
            const isActive = currentId === shell.id;
            const startedAt = resolveWorkingStartedAt(shell);
            return (
              <button
                key={key}
                type="button"
                onClick={() => openShell(shell)}
                className={cn(
                  "am-focus-tray-item flex h-7 w-full min-w-0 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  isActive && "am-focus-tray-item-active",
                )}
              >
                <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-info-foreground" />
                {projectName ? (
                  <span
                    title={projectName}
                    className="am-focus-tray-proj max-w-22 shrink-0 truncate rounded px-1.5 py-0.5 text-[0.65625rem] leading-none font-medium text-sidebar-muted-foreground"
                  >
                    {projectName}
                  </span>
                ) : null}
                <span className="min-w-0 flex-1 truncate text-xs font-medium text-sidebar-foreground">
                  {shell.title}
                </span>
                <FocusTrayElapsed environmentId={shell.environmentId} startedAt={startedAt} />
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function WorkspacePopoutsMenu({ isZh }: { isZh: boolean }) {
  const projectPopouts = useThreadPopoutStore((state) => state.projectPopouts);
  const presets = useThreadPopoutStore((state) => state.presets);
  const pendingRestorePopouts = useThreadPopoutStore((state) => state.pendingRestorePopouts);
  const badgeCount = pendingRestorePopouts.length || projectPopouts.length || presets.length;
  const hasPending = pendingRestorePopouts.length > 0;

  return (
    <Menu>
      <SharedTooltipTrigger
        side="top"
        label={
          hasPending
            ? isZh
              ? `可恢复上次的 ${pendingRestorePopouts.length} 个独立窗口`
              : `Restore ${pendingRestorePopouts.length} previous workspace windows`
            : isZh
              ? "独立工作区窗口与预设"
              : "Workspace windows & presets"
        }
        render={
          <MenuTrigger
            render={
              <button
                type="button"
                aria-label={isZh ? "独立工作区窗口与预设" : "Workspace windows & presets"}
                className={cn(
                  "inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5 text-xs font-medium outline-none [-webkit-app-region:no-drag] transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring",
                  hasPending
                    ? "am-running-pill-needs"
                    : projectPopouts.length > 0
                      ? "text-sidebar-foreground/85"
                      : "text-sidebar-muted-foreground",
                )}
              />
            }
          />
        }
      >
        <AppWindowIcon aria-hidden className="size-3.5 shrink-0" />
        {badgeCount > 0 ? <span className="tabular-nums text-[0.6875rem]">{badgeCount}</span> : null}
      </SharedTooltipTrigger>

      <MenuPopup side="top" align="end" sideOffset={6} className="w-64">
        {hasPending ? (
          <>
            <MenuGroup>
              <MenuGroupLabel>
                {isZh ? "上次会话未恢复" : "Previous session"}
              </MenuGroupLabel>
              <MenuItem onClick={() => retryRestoreWorkspacePopouts()}>
                <RotateCcwIcon className="size-3.5" />
                <span>
                  {isZh
                    ? `恢复上次的 ${pendingRestorePopouts.length} 个窗口`
                    : `Restore ${pendingRestorePopouts.length} windows`}
                </span>
              </MenuItem>
              <MenuItem onClick={() => dismissPendingRestorePopouts()}>
                <XIcon className="size-3.5" />
                <span>{isZh ? "忽略此次恢复" : "Dismiss"}</span>
              </MenuItem>
            </MenuGroup>
            <MenuSeparator />
          </>
        ) : null}

        {projectPopouts.length > 0 ? (
          <>
            <MenuGroup>
              <MenuGroupLabel>{isZh ? "已打开的独立窗口" : "Open workspaces"}</MenuGroupLabel>
              {projectPopouts.map((popout) => {
                const label = formatProjectPopoutLabel(popout);
                const isSaved =
                  popout.presetId != null && presets.some((preset) => preset.id === popout.presetId);
                return (
                  <MenuSub key={popout.key}>
                    <MenuSubTrigger onClick={() => revealProjectPopoutByKey(popout.key)}>
                      <AppWindowIcon className="size-3.5" />
                      <span className="min-w-0 flex-1 truncate">{label}</span>
                      <MenuItemDetail>{popout.projects.length}</MenuItemDetail>
                    </MenuSubTrigger>
                    <MenuSubPopup>
                      <MenuItem onClick={() => revealProjectPopoutByKey(popout.key)}>
                        <AppWindowIcon className="size-3.5" />
                        <span>{isZh ? "切到此窗口" : "Focus window"}</span>
                      </MenuItem>
                      <MenuItem
                        onClick={() => {
                          const saved = saveProjectPopoutAsPreset(popout.key);
                          if (saved) {
                            toastManager.add({
                              type: "success",
                              title: isSaved
                                ? isZh
                                  ? `已更新预设「${saved.name}」`
                                  : `Updated preset "${saved.name}"`
                                : isZh
                                  ? `已保存预设「${saved.name}」`
                                  : `Saved preset "${saved.name}"`,
                            });
                          }
                        }}
                      >
                        {isSaved ? (
                          <BookmarkCheckIcon className="size-3.5" />
                        ) : (
                          <BookmarkIcon className="size-3.5" />
                        )}
                        <span>
                          {isSaved
                            ? isZh
                              ? "更新预设"
                              : "Update preset"
                            : isZh
                              ? "保存为预设"
                              : "Save as preset"}
                        </span>
                      </MenuItem>
                      <MenuSeparator />
                      <MenuItem
                        variant="destructive"
                        onClick={() => closeProjectPopoutByKey(popout.key)}
                      >
                        <XIcon className="size-3.5" />
                        <span>{isZh ? "关闭窗口" : "Close window"}</span>
                      </MenuItem>
                    </MenuSubPopup>
                  </MenuSub>
                );
              })}
            </MenuGroup>
            {presets.length > 0 ? <MenuSeparator /> : null}
          </>
        ) : null}

        {presets.length > 0 ? (
          <MenuGroup>
            <MenuGroupLabel>{isZh ? "工作区预设" : "Saved presets"}</MenuGroupLabel>
            {presets.map((preset) => {
              const isOpen = projectPopouts.some((p) => p.presetId === preset.id);
              const detail = preset.projects.map((p) => p.displayName).join(" + ");
              return (
                <MenuItem
                  key={preset.id}
                  onClick={() => openWorkspacePreset(preset)}
                >
                  <BookmarkCheckIcon
                    className={cn("size-3.5", isOpen ? "text-info-foreground" : "opacity-70")}
                  />
                  <span className="min-w-0 flex-1 truncate">{preset.name}</span>
                  <MenuItemDetail className="max-w-24 truncate">{detail}</MenuItemDetail>
                </MenuItem>
              );
            })}
            {presets.length >= 2 ? (
              <MenuItem
                onClick={() => {
                  for (const preset of presets) openWorkspacePreset(preset);
                }}
              >
                <AppWindowIcon className="size-3.5" />
                <span>{isZh ? "一键打开全部预设" : "Open all presets"}</span>
              </MenuItem>
            ) : null}
            <MenuSeparator />
            <MenuSub>
              <MenuSubTrigger>
                <Trash2Icon className="size-3.5" />
                <span>{isZh ? "删除预设" : "Delete preset"}</span>
              </MenuSubTrigger>
              <MenuSubPopup>
                {presets.map((preset) => (
                  <MenuItem
                    key={preset.id}
                    variant="destructive"
                    onClick={() => {
                      deleteProjectPopoutPreset(preset.id);
                      toastManager.add({
                        type: "info",
                        title: isZh
                          ? `已删除预设「${preset.name}」`
                          : `Deleted preset "${preset.name}"`,
                      });
                    }}
                  >
                    <Trash2Icon className="size-3.5" />
                    <span className="min-w-0 flex-1 truncate">{preset.name}</span>
                  </MenuItem>
                ))}
              </MenuSubPopup>
            </MenuSub>
          </MenuGroup>
        ) : projectPopouts.length === 0 && !hasPending ? (
          <div className="px-2.5 py-2 text-xs text-muted-foreground">
            {isZh
              ? "右键项目文件夹打开独立窗口后，可点顶栏书签按钮保存为预设。"
              : "Pop out a project folder, then click the bookmark icon in its header to save a preset."}
          </div>
        ) : null}
      </MenuPopup>
    </Menu>
  );
}

function MainZoomBadge() {
  const gt = useGT();
  const isZh = gt`Copy path` === "复制路径";
  const zoom = useMainWindowZoom();
  const pct = Math.round(zoom * 100);
  if (pct === 100) return null;
  return (
    <SharedTooltipTrigger
      side="top"
      label={isZh ? "主窗口缩放比例（点击重置为 100%）" : "Main window zoom (click to reset to 100%)"}
      render={
        <button
          type="button"
          onClick={() => resetMainWindowZoom()}
          aria-label={isZh ? "重置主窗口缩放为 100%" : "Reset main window zoom to 100%"}
          className="inline-flex h-6 shrink-0 cursor-pointer items-center rounded-md bg-sidebar-foreground/[0.06] px-1.5 text-[0.6875rem] font-medium tabular-nums text-sidebar-foreground outline-none [-webkit-app-region:no-drag] hover:bg-sidebar-row-hover"
        />
      }
    >
      {pct}%
    </SharedTooltipTrigger>
  );
}

function PopoutZoomControl({
  popoutKey,
  onBackdrop = false,
}: {
  popoutKey: string;
  onBackdrop?: boolean;
}) {
  const gt = useGT();
  const isZh = gt`Copy path` === "复制路径";
  const zoom = usePopoutZoom(popoutKey);
  const pct = Math.round(zoom * 100);
  const shortcutHint = isZh
    ? "独立缩放此窗口（支持 ⌘+/- 或 ⌘⌥+/-，不与主窗口联动）"
    : "Independent window zoom (⌘+/- or ⌘⌥+/-, decoupled from main window)";
  return (
    <SharedTooltipTrigger
      side="bottom"
      label={shortcutHint}
      render={
        <span
          className={cn(
            "group/zoom inline-flex h-5 shrink-0 items-center gap-0.5 rounded-md px-1 text-[0.6875rem] tabular-nums [-webkit-app-region:no-drag] transition-opacity",
            onBackdrop
              ? "text-white/80 hover:bg-white/12"
              : "text-sidebar-muted-foreground hover:bg-sidebar-row-hover",
            pct === 100 && "opacity-65 hover:opacity-100",
          )}
        />
      }
    >
      <button
        type="button"
        disabled={zoom <= POPOUT_ZOOM_MIN + 0.001}
        aria-label={isZh ? "缩小独立窗口" : "Zoom out pop-out window"}
        onClick={() => stepPopoutZoom(popoutKey, -POPOUT_ZOOM_STEP)}
        className="inline-flex size-3.5 cursor-pointer items-center justify-center rounded outline-none hover:text-foreground disabled:cursor-default disabled:opacity-35"
      >
        <MinusIcon className="size-2.5" />
      </button>
      <button
        type="button"
        aria-label={isZh ? "重置独立窗口缩放为 100%" : "Reset pop-out zoom to 100%"}
        onClick={() => resetPopoutZoom(popoutKey)}
        className={cn(
          "min-w-7 cursor-pointer rounded px-0.5 text-center font-medium outline-none hover:text-foreground",
          pct !== 100 && (onBackdrop ? "text-white" : "text-sidebar-foreground"),
        )}
      >
        {pct}%
      </button>
      <button
        type="button"
        disabled={zoom >= POPOUT_ZOOM_MAX - 0.001}
        aria-label={isZh ? "放大独立窗口" : "Zoom in pop-out window"}
        onClick={() => stepPopoutZoom(popoutKey, POPOUT_ZOOM_STEP)}
        className="inline-flex size-3.5 cursor-pointer items-center justify-center rounded outline-none hover:text-foreground disabled:cursor-default disabled:opacity-35"
      >
        <PlusIcon className="size-2.5" />
      </button>
    </SharedTooltipTrigger>
  );
}
export function SidebarBrandWidthProbe({
  isElectron,
  onWidthChange,
}: {
  isElectron: boolean;
  onWidthChange: (width: number) => void;
}) {
  const observeWidth = (probe: HTMLDivElement) => {
    return observeResize(probe, ([entry]) => {
      if (entry) onWidthChange(entry.borderBoxSize[0]?.inlineSize ?? probe.offsetWidth);
    });
  };

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none invisible fixed top-0 left-0 flex w-max border-r border-transparent pr-3"
      ref={observeWidth}
    >
      <div className="ml-[var(--workspace-titlebar-content-left)] flex gap-1">
        <SidebarBrandMark onBackdrop={false} />
        {isElectron ? <div className="w-[calc(2*var(--workspace-titlebar-control-size))]" /> : null}
      </div>
    </div>
  );
}

function HistoryNavigationButton({
  direction,
  onBackdrop,
}: {
  direction: HistoryDirection;
  onBackdrop: boolean;
}) {
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const enabled = useCanNavigateHistory(direction);
  const gt = useGT();
  const label = direction === "back" ? gt`Go back` : gt`Go forward`;
  const shortcutLabel = shortcutLabelForCommand(
    keybindings,
    direction === "back" ? "navigation.back" : "navigation.forward",
  );
  const Icon = direction === "back" ? ArrowLeftIcon : ArrowRightIcon;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          aria-label={label}
          className={cn(
            "[-webkit-app-region:no-drag]",
            onBackdrop && "relative top-auto translate-y-0",
          )}
          disabled={!enabled}
          onClick={() => navigateHistory(direction)}
          size="icon-sm"
          variant={onBackdrop ? "media-navigation" : "ghost"}
        />
      }
      label={
        <>
          {label}
          {shortcutLabel ? ` (${shortcutLabel})` : ""}
        </>
      }
      side="bottom"
    >
      <Icon className="size-3.5" />
    </SharedTooltipTrigger>
  );
}

function PopoutWorkspaceBrand({
  popout,
  onBackdrop,
}: {
  popout: ProjectPopout;
  onBackdrop: boolean;
}) {
  const gt = useGT();
  const isZh = gt`Copy path` === "复制路径";
  const label = formatProjectPopoutLabel(popout);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const projectNames = popout.projects.map((p) => p.displayName).join(" · ");

  const commit = () => {
    setProjectPopoutTitle(popout.key, draft);
    setEditing(false);
  };

  if (editing) {
    return (
      <div
        className={cn(
          "relative z-10 ml-[var(--workspace-titlebar-content-left)] hidden h-7 min-w-0 flex-1 items-center gap-1.5 [-webkit-app-region:no-drag] md:flex",
          onBackdrop ? "text-white" : "text-foreground",
        )}
      >
        <AppWindowIcon aria-hidden className="size-3.5 shrink-0 opacity-80" />
        <input
          type="text"
          autoFocus
          value={draft}
          placeholder={formatProjectPopoutLabel({ projects: popout.projects, customTitle: null })}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit();
            } else if (event.key === "Escape") {
              event.preventDefault();
              setEditing(false);
            }
          }}
          className={cn(
            "h-6 min-w-0 flex-1 rounded px-1.5 text-sm font-medium outline-none ring-1",
            onBackdrop
              ? "bg-white/15 text-white placeholder:text-white/55 ring-white/35 focus:ring-white/70"
              : "bg-background/85 text-foreground placeholder:text-muted-foreground ring-border focus:ring-ring",
          )}
        />
      </div>
    );
  }

  const presets = useThreadPopoutStore((state) => state.presets);
  const isSavedPreset =
    popout.presetId != null && presets.some((preset) => preset.id === popout.presetId);

  const handleSavePreset = () => {
    const saved = saveProjectPopoutAsPreset(popout.key);
    if (!saved) return;
    toastManager.add({
      type: "success",
      title: isSavedPreset
        ? isZh
          ? `已更新工作区预设「${saved.name}」`
          : `Updated workspace preset "${saved.name}"`
        : isZh
          ? `已保存工作区预设「${saved.name}」`
          : `Saved workspace preset "${saved.name}"`,
    });
  };

  return (
    <div className="relative z-10 ml-[var(--workspace-titlebar-content-left)] hidden h-7 min-w-0 flex-1 items-center gap-0.5 md:flex">
      <SharedTooltipTrigger
        side="bottom"
        label={
          <span className="flex flex-col gap-0.5">
            <span className="font-medium">{projectNames}</span>
            <span className="opacity-75">
              {isZh ? "双击重命名此独立窗口" : "Double-click to rename workspace"}
            </span>
          </span>
        }
        render={
          <button
            type="button"
            onDoubleClick={() => {
              setDraft(popout.customTitle ?? "");
              setEditing(true);
            }}
            className={cn(
              "flex h-7 min-w-0 flex-1 cursor-text items-center gap-1.5 overflow-hidden rounded-md px-1 text-left outline-hidden [-webkit-app-region:no-drag] ring-ring focus-visible:ring-2 focus-visible:ring-inset",
              onBackdrop
                ? "text-white hover:bg-white/12"
                : "text-foreground hover:bg-sidebar-row-hover",
            )}
          />
        }
      >
        <AppWindowIcon aria-hidden className="size-3.5 shrink-0 opacity-85" />
        <span className="min-w-0 truncate text-sm font-medium tracking-tight">{label}</span>
      </SharedTooltipTrigger>

      <PopoutZoomControl popoutKey={popout.key} onBackdrop={onBackdrop} />

      <SharedTooltipTrigger
        side="bottom"
        label={
          isSavedPreset
            ? isZh
              ? "已保存预设（点击更新当前项目组合）"
              : "Saved preset (click to update)"
            : isZh
              ? "保存当前项目组合为工作区预设"
              : "Save workspace as preset"
        }
        render={
          <button
            type="button"
            aria-label={isZh ? "保存为工作区预设" : "Save workspace preset"}
            onClick={handleSavePreset}
            className={cn(
              "flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md outline-hidden [-webkit-app-region:no-drag] ring-ring focus-visible:ring-2 focus-visible:ring-inset",
              onBackdrop
                ? isSavedPreset
                  ? "text-white hover:bg-white/15"
                  : "text-white/70 hover:bg-white/15 hover:text-white"
                : isSavedPreset
                  ? "text-info-foreground hover:bg-sidebar-row-hover"
                  : "text-muted-foreground hover:bg-sidebar-row-hover hover:text-foreground",
            )}
          />
        }
      >
        {isSavedPreset ? (
          <BookmarkCheckIcon className="size-3.5" />
        ) : (
          <BookmarkIcon className="size-3.5" />
        )}
      </SharedTooltipTrigger>
    </div>
  );
}

function SidebarBrand({ onBackdrop }: { onBackdrop: boolean }) {
  const gt = useGT();
  const router = useRouter();
  return (
    <Link
      aria-label={gt`T3 Code home`}
      className={cn(
        "relative z-10 ml-[var(--workspace-titlebar-content-left)] hidden h-7 w-fit min-w-0 shrink-0 items-center overflow-hidden rounded-md outline-hidden ring-ring focus-visible:ring-2 focus-visible:ring-inset md:flex",
        onBackdrop ? "text-white" : "text-foreground",
      )}
      onClick={(event) => {
        // Modified clicks open another tab or window.
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        // Home would replace itself with this same draft, leaving a duplicate Back stop.
        if (isHomeDraftOpen(router)) event.preventDefault();
      }}
      to="/"
    >
      <SidebarBrandMark onBackdrop={onBackdrop} />
    </Link>
  );
}

function SidebarBrandMark({ onBackdrop: _onBackdrop }: { onBackdrop: boolean }) {
  return (
    <span className="inline-flex min-w-0 items-baseline gap-1 text-sm font-medium tracking-tight">
      <T3Wordmark aria-hidden className="size-3.5 shrink-0 self-center" />
      <span className="shrink-0 [text-box:trim-both_cap_alphabetic] supports-[text-box:trim-both_cap_alphabetic]:py-1">
        {/* oxlint-disable-next-line t3code/no-untranslated-copy -- build name */}
        {"Agent Map"}
      </span>
    </span>
  );
}

function SidebarUtilityItem({
  icon,
  label,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    // Shrinks only when the footer row runs out of room.
    <SidebarMenuItem className="min-w-0 *:max-w-full">
      <SharedTooltipTrigger
        render={
          <SidebarMenuButton aria-label={label} onClick={onClick} size="icon">
            {icon}
          </SidebarMenuButton>
        }
        label={label}
      />
    </SidebarMenuItem>
  );
}

const SidebarUtilityMenu = memo(function SidebarUtilityMenu() {
  const navigate = useNavigate();
  const navigateToMainApp = useNavigateToMainApp();
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const isOnUtilityPage = useLocation({
    select: (location) => isSidebarUtilityPage(location.pathname),
  });
  const hasMcpFailures = useAtomValue(hasMcpFailuresAtom);
  const isWrappedUnopened = useWrappedUnopened();
  const pullRequestsSupported = usePullRequestsSupported();
  const issuesSupported = useIssuesSupported();
  const [hiddenEntries] = useHiddenNavigationEntries();
  const closeMobileSidebar = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
  };
  const handlePullRequestsClick = () => {
    closeMobileSidebar();
    void navigate({
      to: "/pull-requests",
      search: readPullRequestListPreferences(),
    });
  };
  const handleIssuesClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/issues", search: readIssueListPreferences() });
  };
  const handleSettingsClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/settings" });
  };

  const handleUsageClick = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
    void navigate({ to: "/usage" });
  };

  const handleWrappedClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/wrapped" });
  };

  const handleBackClick = () => {
    closeMobileSidebar();
    void navigateToMainApp();
  };

  return (
    // Keep room for undo and updates at the minimum sidebar width.
    <SidebarMenu className="flex-row items-center @max-[14.5rem]:has-[[data-host-pressure]]:[&_[data-size=icon]]:max-w-6">
      {isOnUtilityPage ? (
        <SidebarMenuItem className="min-w-0 flex-1">
          <SidebarMenuButton onClick={handleBackClick}>
            <ArrowLeftIcon />
            <span>
              <T>Back</T>
            </span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      ) : (
        <>
          <SidebarUtilityItem
            icon={
              <>
                <SettingsIcon />
                {hasMcpFailures ? (
                  <span
                    aria-hidden
                    className="absolute right-1 top-1 size-2 rounded-full bg-warning ring-2 ring-sidebar"
                  />
                ) : null}
              </>
            }
            label={gt`Settings`}
            onClick={handleSettingsClick}
          />
          {pullRequestsSupported && !hiddenEntries.includes("pullRequests") ? (
            <SidebarUtilityItem
              icon={<PullRequestGlyph.pullRequest />}
              label={gt`Pull requests`}
              onClick={handlePullRequestsClick}
            />
          ) : null}
          {issuesSupported && !hiddenEntries.includes("issues") ? (
            <SidebarUtilityItem
              icon={<IssueGlyph.issue />}
              label={gt({ context: "sidebar link to the list of issues" })`Issues`}
              onClick={handleIssuesClick}
            />
          ) : null}
          {!hiddenEntries.includes("usage") ? (
            <SidebarUtilityItem
              icon={<ChartNoAxesColumnIcon />}
              label={gt`Usage`}
              onClick={handleUsageClick}
            />
          ) : null}
          <SidebarUtilityItem
            icon={
              <>
                <GiftIcon />
                {isWrappedUnopened ? (
                  <span
                    aria-hidden
                    className="absolute right-1 top-1 size-2 rounded-full bg-primary ring-2 ring-sidebar"
                  />
                ) : null}
              </>
            }
            label={gt`Wrapped 2026`}
            onClick={handleWrappedClick}
          />
        </>
      )}
      <SidebarThreadUndoNotice />
      <SidebarHostPressureWarning />
      <SidebarUpdatePill />
      {threadPopoutsSupported ? (
        <SidebarMenuItem className="ml-auto flex shrink-0 items-center gap-1">
          <WorkspacePopoutsMenu isZh={gt`Copy path` === "复制路径"} />
          <MainZoomBadge />
        </SidebarMenuItem>
      ) : null}
    </SidebarMenu>
  );
});

export const SidebarChromeFooter = memo(function SidebarChromeFooter({
  isElectron,
}: {
  isElectron: boolean;
}) {
  return (
    <SidebarFooter className="@container">
      {/* Half the footer's gap: the icon buttons below already have space above their icons. */}
      <div className="-mb-1 flex flex-col gap-2 empty:hidden">
        <SidebarProviderUpdatePill />
        <SidebarUpdateArchitectureWarning />
      </div>
      <div className={cn(isElectron && "drag-region")}>
        <SidebarUtilityMenu />
      </div>
    </SidebarFooter>
  );
});
