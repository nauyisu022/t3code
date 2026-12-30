import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { formatCompactRelativeTime } from "@t3tools/client-runtime/relative-time";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";
import { threadChipCopyTarget } from "@t3tools/client-runtime/thread-reference";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useNavigate } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useGT, useMessages } from "gt-react";
import {
  BotIcon,
  CheckIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotDashedIcon,
  FolderGit2Icon,
  GitBranchIcon,
  MessageCircleQuestionIcon,
  MessagesSquareIcon,
  Undo2Icon,
  UnplugIcon,
} from "lucide-react";
import {
  createContext,
  useContext,
  useState,
  type Dispatch,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type SetStateAction,
} from "react";

import { contextMenuSourceOf } from "~/contextMenuSource";
import { useLocalStorage, writeLocalStorageValue } from "~/hooks/useLocalStorage";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useThreadRouteTarget } from "~/hooks/useThreadRouteTarget";
import { configuredHostedAppUrl } from "~/hostedPairing";
import { copyThreadReference } from "~/lib/copyThreadReference";
import { resolveThreadOpenRoute } from "~/lib/sideChatPane";
import { cn } from "~/lib/utils";
import { readLocalApi } from "~/localApi";
import {
  selectActiveRightPanelSurface,
  selectThreadRightPanelState,
  useRightPanelStore,
} from "~/rightPanelStore";
import { readThreadShell, useChildThreadFamily } from "~/state/entities";
import { buildThreadRouteParams } from "~/threadRoutes";
import { useUiStateStore } from "~/uiStateStore";
import { formatWorktreePathForDisplay } from "~/worktreeCleanup";
import { resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export function isScratchWorktreePath(worktreePath: string | null | undefined): boolean {
  const wt = worktreePath?.trim();
  if (!wt) return false;
  return /(?:^|[\\/])\.t3[\\/]scratch(?:[\\/]|$)/i.test(wt);
}

function checkoutWorktreeLeaf(worktreePath: string): string {
  const parts = worktreePath.split(/[\\/]/).filter(Boolean);
  return parts.at(-1) ?? worktreePath;
}

function CheckoutTooltipBody({
  branch,
  worktreePath,
}: {
  readonly branch: string | null;
  readonly worktreePath: string | null;
}) {
  const wt = worktreePath?.trim() || null;
  if (!branch && !wt) return null;
  return (
    <span className="flex max-w-64 flex-col gap-1 text-left">
      {branch ? (
        <span className="flex min-w-0 items-center gap-1.5" dir="ltr">
          <GitBranchIcon aria-hidden className="size-3 shrink-0 opacity-75" />
          <span className="truncate font-mono text-[0.71875rem]">{branch}</span>
        </span>
      ) : null}
      {wt ? (
        <span className="flex min-w-0 items-center gap-1.5" dir="ltr">
          <FolderGit2Icon aria-hidden className="size-3 shrink-0 opacity-75" />
          <span className="truncate font-mono text-[0.71875rem]">
            {formatWorktreePathForDisplay(wt)}
          </span>
        </span>
      ) : null}
    </span>
  );
}

function isDefaultBranchName(branch: string | null): boolean {
  if (!branch) return false;
  const normalized = branch.trim().toLowerCase();
  return normalized === "main" || normalized === "master";
}

/** Compact borderless branch/worktree tag shared across main rows, child rows, and right-pane headers. */
export function ThreadCheckoutBadge({
  branch,
  worktreePath,
  maxWidthClassName = "max-w-[4.5rem]",
  side = "top",
  showTooltip = true,
  hideDefaultBranch = false,
}: {
  readonly branch: string | null;
  readonly worktreePath: string | null;
  readonly maxWidthClassName?: string | undefined;
  readonly side?: "top" | "bottom" | "right" | undefined;
  readonly showTooltip?: boolean | undefined;
  readonly hideDefaultBranch?: boolean | undefined;
}) {
  const rawWt = worktreePath?.trim() || null;
  const wt = rawWt && !isScratchWorktreePath(rawWt) ? rawWt : null;
  if (!branch && !wt) return null;
  if (hideDefaultBranch && !wt && isDefaultBranchName(branch)) return null;
  const text = branch ?? (wt ? checkoutWorktreeLeaf(wt) : "");
  const tag = (
    <span
      dir="ltr"
      className={cn(
        "am-checkout-badge inline-flex min-w-0 shrink items-center gap-0.5 px-0.5 font-mono text-[0.65625rem] leading-none",
        wt ? "am-checkout-worktree" : "am-checkout-branch",
        maxWidthClassName,
      )}
    >
      {wt ? <FolderGit2Icon aria-hidden className="size-2.5 shrink-0" /> : null}
      <span className="min-w-0 truncate">{text}</span>
    </span>
  );
  if (!showTooltip) return tag;
  return (
    <SharedTooltipTrigger
      render={tag}
      label={<CheckoutTooltipBody branch={branch} worktreePath={wt} />}
      side={side}
    />
  );
}

/** Settles or un-settles a side chat. Absent while its server cannot. */
type SetSettled = ((threadRef: ScopedThreadRef, settled: boolean) => void) | undefined;
type DeleteSideChat = ((threadRef: ScopedThreadRef) => void) | undefined;
type TreeBadgeStatus = "needs-you" | "working" | null;
type ScreenLocation = "main" | "beside" | "beside-inactive" | null;

// ponytail: fixed cap of 3 subagents, like @nathanclark's design; make it a setting if asked.
const VISIBLE = 3;
/** Rows an opened list shows at first and adds per "Show more": one session can have hundreds. */
const PAGE = 20;

const AGENT_TREES_KEY = "t3code:sidebar:agent-trees";
const MAX_SAVED_AGENT_TREES = 200;
/**
 * Which threads list their children, by thread key. `all` is the last Expand all or Collapse all
 * and covers threads without their own choice.
 */
const AgentTrees = Schema.Struct({
  all: Schema.NullOr(Schema.Boolean),
  byKey: Schema.Record(Schema.String, Schema.Boolean),
});
type AgentTrees = typeof AgentTrees.Type;
const DEFAULT_AGENT_TREES: AgentTrees = { all: null, byKey: {} };

interface AgentTreesContextValue {
  readonly trees: AgentTrees;
  readonly setTrees: Dispatch<SetStateAction<AgentTrees>>;
}

const AgentTreesContext = createContext<AgentTreesContextValue | null>(null);

/** Isolates nested side-chat/subagent expand-collapse state to the current pop-out window. */
export function IsolatedAgentTreesProvider({ children }: { readonly children: ReactNode }) {
  const [trees, setTrees] = useState<AgentTrees>(DEFAULT_AGENT_TREES);
  return <AgentTreesContext value={{ trees, setTrees }}>{children}</AgentTreesContext>;
}

export function setAllAgentTreesExpanded(expanded: boolean) {
  writeLocalStorageValue(
    AGENT_TREES_KEY,
    { all: expanded, byKey: {} },
    DEFAULT_AGENT_TREES,
    AgentTrees,
  );
}

export function collapseOtherAgentTrees(keepKeys: ReadonlyArray<string>) {
  writeLocalStorageValue(
    AGENT_TREES_KEY,
    { all: false, byKey: Object.fromEntries(keepKeys.map((key) => [key, true])) },
    DEFAULT_AGENT_TREES,
    AgentTrees,
  );
}

export function useAgentTreeActions() {
  const isolated = useContext(AgentTreesContext);
  return {
    setAllExpanded: (expanded: boolean) => {
      if (isolated) {
        isolated.setTrees({ all: expanded, byKey: {} });
        return;
      }
      setAllAgentTreesExpanded(expanded);
    },
    collapseOthers: (keepKeys: ReadonlyArray<string>) => {
      if (isolated) {
        isolated.setTrees({
          all: false,
          byKey: Object.fromEntries(keepKeys.map((key) => [key, true])),
        });
        return;
      }
      collapseOtherAgentTrees(keepKeys);
    },
  };
}

function summarizeTreeMeta(nodes: ReadonlyArray<ChildNode<EnvironmentThreadShell>>): {
  readonly count: number;
  readonly status: TreeBadgeStatus;
} {
  let count = 0;
  let status: TreeBadgeStatus = null;
  const walk = (list: ReadonlyArray<ChildNode<EnvironmentThreadShell>>) => {
    for (const node of list) {
      if (!node.settled) {
        count++;
        const rowStatus = resolveThreadListRowStatus(node.shell);
        if (
          rowStatus === "approval" ||
          rowStatus === "input" ||
          rowStatus === "action" ||
          rowStatus === "request"
        ) {
          status = "needs-you";
        } else if ((rowStatus === "preparing" || rowStatus === "working") && status !== "needs-you") {
          status = "working";
        }
      }
      if (node.children.length > 0) walk(node.children);
    }
  };
  walk(nodes);
  return { count, status };
}

interface ChildNode<T> {
  readonly shell: T;
  readonly children: ReadonlyArray<ChildNode<T>>;
  /** It and everything under it is settled, so lists keep it behind their settled row. */
  readonly settled: boolean;
}

/** The side chats and subagents under a thread, nested: side chats first, each kind newest first. */
export function childThreadTree<
  T extends Pick<EnvironmentThreadShell, "id" | "createdAt" | "settledOverride" | "lineage">,
>(rootId: string, shells: ReadonlyArray<T>): ReadonlyArray<ChildNode<T>> {
  const byParent = new Map<string | null, T[]>();
  for (const shell of shells) {
    const siblings = byParent.get(shell.lineage.parentThreadId);
    if (siblings) siblings.push(shell);
    else byParent.set(shell.lineage.parentThreadId, [shell]);
  }
  const nodesUnder = (parentId: string): ReadonlyArray<ChildNode<T>> =>
    (byParent.get(parentId) ?? [])
      .toSorted(
        (a, b) =>
          Number(b.lineage.sideChat === true) - Number(a.lineage.sideChat === true) ||
          Date.parse(b.createdAt) - Date.parse(a.createdAt),
      )
      .map((shell) => {
        const children = nodesUnder(shell.id);
        return {
          shell,
          children,
          settled: shell.settledOverride === "settled" && children.every((child) => child.settled),
        };
      });
  return nodesUnder(rootId);
}

/** The side chats under a thread, at any depth, that are not settled yet. */
export function openSideChatsUnder<
  T extends Pick<EnvironmentThreadShell, "id" | "createdAt" | "settledOverride" | "lineage">,
>(rootId: string, shells: ReadonlyArray<T>): ReadonlyArray<T> {
  const collect = (nodes: ReadonlyArray<ChildNode<T>>): ReadonlyArray<T> =>
    nodes.flatMap(({ shell, children }) => [
      ...(shell.lineage.sideChat === true && shell.settledOverride !== "settled" ? [shell] : []),
      ...collect(children),
    ]);
  return collect(childThreadTree(rootId, shells));
}

function useAgentTrees() {
  const isolated = useContext(AgentTreesContext);
  const [storedTrees, setStoredTrees] = useLocalStorage(
    AGENT_TREES_KEY,
    DEFAULT_AGENT_TREES,
    AgentTrees,
  );
  const trees = isolated ? isolated.trees : storedTrees;
  const setTrees = isolated ? isolated.setTrees : setStoredTrees;
  return {
    /** Until the user chooses, a list is open while it has something that is not settled. */
    isOpen: (key: string, nodes: ReadonlyArray<ChildNode<unknown>>) =>
      trees.byKey[key] ?? (trees.all !== false && nodes.some((node) => !node.settled)),
    /** The user opened this list, so it shows more than the first few subagents. */
    isChosen: (key: string) => (trees.byKey[key] ?? trees.all) === true,
    setExpanded: (key: string, expanded: boolean) =>
      setTrees((current) => {
        const rest = Object.entries(current.byKey).filter(([other]) => other !== key);
        const saved = rest.slice(1 - MAX_SAVED_AGENT_TREES);
        return { ...current, byKey: Object.fromEntries([...saved, [key, expanded]]) };
      }),
  };
}

/** Sits in the gutter before a row's icon, out of the flow, so titles line up with or without it. */
function ChildrenToggle(props: {
  readonly rowId: string;
  readonly title: string;
  readonly expanded: boolean;
  readonly onToggle: () => void;
  readonly className?: string | undefined;
  readonly badgeCount?: number | undefined;
  readonly badgeStatus?: TreeBadgeStatus | undefined;
}) {
  const gt = useGT();
  const baseLabel = gt`Side chats and subagents of ${{ title: props.title }}`;
  const count = props.badgeCount ?? 0;
  const status = props.badgeStatus ?? null;
  const label = count > 0 ? `${baseLabel} (${count})` : baseLabel;
  return (
    <button
      type="button"
      data-sidebar-disclosure-for={props.rowId}
      aria-expanded={props.expanded}
      aria-label={label}
      title={label}
      onClick={(event) => {
        // Inside a session row, a click would also open the session.
        event.stopPropagation();
        props.onToggle();
      }}
      className={cn(
        "absolute inset-y-0 start-0 z-20 flex w-4 cursor-pointer items-center rounded-md text-icon-muted outline-none hover:bg-sidebar-row-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        !props.expanded && count > 0 && "am-chevron-has-active",
        props.className,
      )}
    >
      <ChevronDownIcon
        aria-hidden
        className={cn("size-3 transition-transform", !props.expanded && "-rotate-90")}
      />
    </button>
  );
}

/** Compact count pill shown on a collapsed session row when it holds active side chats or subagents. */
export function SidebarSubagentsCollapsedBadge({
  threadRef,
}: {
  readonly threadRef: ScopedThreadRef;
}) {
  const { isOpen } = useAgentTrees();
  const nodes = childThreadTree(threadRef.threadId, useChildThreadFamily(threadRef));
  if (nodes.length === 0) return null;
  const threadKey = scopedThreadKey(threadRef);
  if (isOpen(threadKey, nodes)) return null;
  const meta = summarizeTreeMeta(nodes);
  if (meta.count === 0) return null;
  return (
    <span
      aria-hidden
      className={cn(
        "am-collapsed-count shrink-0 tabular-nums",
        meta.status === "needs-you"
          ? "am-collapsed-count-needs"
          : meta.status === "working"
            ? "am-collapsed-count-working"
            : null,
      )}
    >
      {meta.count}
    </span>
  );
}

/** The chevron on a session row. Sessions without side chats or subagents have none. */
export function SidebarSubagentsToggle({
  threadRef,
  title,
  className,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly title: string;
  readonly className?: string | undefined;
}) {
  const { isOpen, setExpanded } = useAgentTrees();
  const nodes = childThreadTree(threadRef.threadId, useChildThreadFamily(threadRef));
  if (nodes.length === 0) return null;
  const threadKey = scopedThreadKey(threadRef);
  const expanded = isOpen(threadKey, nodes);
  const meta = summarizeTreeMeta(nodes);
  return (
    <ChildrenToggle
      rowId={threadKey}
      title={title}
      expanded={expanded}
      onToggle={() => setExpanded(threadKey, !expanded)}
      className={className}
      badgeCount={meta.count}
      badgeStatus={meta.status}
    />
  );
}

/**
 * A session's side chats and subagents, listed under its row. Settled ones wait behind a count.
 * Design after @nathanclark (x.com/nathanclark/status/2130445090837704962).
 */
export function SidebarNestedSubagents({
  threadRef,
  parentBranch,
  parentWorktreePath,
  onSetSettled,
  onDeleteSideChat,
  activeMainRef,
  onSelectChild,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly parentBranch?: string | null | undefined;
  readonly parentWorktreePath?: string | null | undefined;
  readonly onSetSettled: SetSettled;
  readonly onDeleteSideChat?: DeleteSideChat;
  /** Optional override for the active main thread when rendered inside a project pop-out window. */
  readonly activeMainRef?: ScopedThreadRef | null | undefined;
  /** Optional custom click handler when rendered inside a project pop-out window. */
  readonly onSelectChild?:
    | ((childRef: ScopedThreadRef, shell: EnvironmentThreadShell) => void)
    | undefined;
}) {
  const { isOpen } = useAgentTrees();
  const nodes = childThreadTree(threadRef.threadId, useChildThreadFamily(threadRef));
  const threadKey = scopedThreadKey(threadRef);
  if (nodes.length === 0 || !isOpen(threadKey, nodes)) return null;
  return (
    <ChildList
      nodes={nodes}
      ownerKey={threadKey}
      parentRow={threadKey}
      parentBranch={parentBranch ?? null}
      parentWorktreePath={parentWorktreePath ?? null}
      inSettled={false}
      onSetSettled={onSetSettled}
      onDeleteSideChat={onDeleteSideChat}
      activeMainRef={activeMainRef}
      onSelectChild={onSelectChild}
    />
  );
}

interface ChildListProps {
  readonly nodes: ReadonlyArray<ChildNode<EnvironmentThreadShell>>;
  /** The key of the thread whose children these are. */
  readonly ownerKey: string;
  /** The sidebar row these rows sit under, for arrow keys. */
  readonly parentRow: string;
  readonly parentBranch: string | null;
  readonly parentWorktreePath: string | null;
  /** The user already opened the settled row above, so nothing here hides again. */
  readonly inSettled: boolean;
  readonly onSetSettled: SetSettled;
  readonly onDeleteSideChat?: DeleteSideChat;
  readonly activeMainRef?: ScopedThreadRef | null | undefined;
  readonly onSelectChild?:
    | ((childRef: ScopedThreadRef, shell: EnvironmentThreadShell) => void)
    | undefined;
}

function ChildList({
  nodes,
  ownerKey,
  parentRow,
  parentBranch,
  parentWorktreePath,
  inSettled,
  onSetSettled,
  onDeleteSideChat,
  activeMainRef,
  onSelectChild,
}: ChildListProps) {
  const gt = useGT();
  const { isChosen } = useAgentTrees();
  const [settledOpen, setSettledOpen] = useState(false);
  const current = inSettled ? nodes : nodes.filter((node) => !node.settled);
  const settled = inSettled ? [] : nodes.filter((node) => node.settled);
  const sideChats = current.filter((node) => node.shell.lineage.sideChat === true).length;
  const settledRow = `${parentRow}:settled`;
  return (
    <ul className="am-tree flex flex-col gap-0.5 pt-0.5" aria-label={gt`Subagents and side chats`}>
      <ChildRows
        nodes={current}
        first={isChosen(ownerKey) ? PAGE : sideChats + VISIBLE}
        parentRow={parentRow}
        parentBranch={parentBranch}
        parentWorktreePath={parentWorktreePath}
        inSettled={inSettled}
        onSetSettled={onSetSettled}
        onDeleteSideChat={onDeleteSideChat}
        activeMainRef={activeMainRef}
        onSelectChild={onSelectChild}
      />
      {settled.length > 0 ? (
        <li>
          <button
            type="button"
            data-sidebar-row={settledRow}
            data-sidebar-parent={parentRow}
            aria-expanded={settledOpen}
            onClick={() => setSettledOpen(!settledOpen)}
            className="flex h-6 w-full cursor-pointer items-center gap-1.5 rounded-md ps-4 pe-1 text-left text-xs text-secondary-label outline-none hover:bg-sidebar-row-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <span className="flex size-4 shrink-0 items-center justify-center">
              <ChevronDownIcon aria-hidden className={cn("size-3", !settledOpen && "-rotate-90")} />
            </span>
            <span>{gt`${{ count: settled.length }} settled`}</span>
          </button>
          {settledOpen ? (
            <ul className="am-tree-settled flex flex-col gap-0.5 pt-0.5">
              <ChildRows
                nodes={settled}
                first={PAGE}
                parentRow={settledRow}
                parentBranch={parentBranch}
                parentWorktreePath={parentWorktreePath}
                inSettled
                onSetSettled={onSetSettled}
                onDeleteSideChat={onDeleteSideChat}
                activeMainRef={activeMainRef}
                onSelectChild={onSelectChild}
              />
            </ul>
          ) : null}
        </li>
      ) : null}
    </ul>
  );
}

function ChildRows(props: {
  readonly nodes: ReadonlyArray<ChildNode<EnvironmentThreadShell>>;
  /** Rows shown before the user asks for more. */
  readonly first: number;
  readonly parentRow: string;
  readonly parentBranch: string | null;
  readonly parentWorktreePath: string | null;
  readonly inSettled: boolean;
  readonly onSetSettled: SetSettled;
  readonly onDeleteSideChat?: DeleteSideChat;
  readonly activeMainRef?: ScopedThreadRef | null | undefined;
  readonly onSelectChild?:
    | ((childRef: ScopedThreadRef, shell: EnvironmentThreadShell) => void)
    | undefined;
}) {
  const gt = useGT();
  const [extra, setExtra] = useState(0);
  const shown = props.nodes.slice(0, props.first + extra);
  const hidden = props.nodes.length - shown.length;
  return (
    <>
      {shown.map((node, index) => (
        <ChildRow
          key={node.shell.id}
          node={node}
          parentRow={props.parentRow}
          parentBranch={props.parentBranch}
          parentWorktreePath={props.parentWorktreePath}
          inSettled={props.inSettled}
          splitBefore={
            index > 0 &&
            node.shell.lineage.sideChat !== true &&
            shown[index - 1]?.shell.lineage.sideChat === true
          }
          onSetSettled={props.onSetSettled}
          onDeleteSideChat={props.onDeleteSideChat}
          activeMainRef={props.activeMainRef}
          onSelectChild={props.onSelectChild}
        />
      ))}
      {hidden > 0 ? (
        <li>
          <button
            type="button"
            data-sidebar-row={`${props.parentRow}:more`}
            data-sidebar-parent={props.parentRow}
            className="h-6 cursor-pointer rounded-md ps-9.5 pe-2 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            onClick={() => setExtra(extra + PAGE)}
          >
            {gt`Show ${{ count: Math.min(hidden, PAGE) }} more`}
          </button>
        </li>
      ) : null}
    </>
  );
}

/** Where the thread is on screen: in the main pane, active in the right panel, open as a background tab, or closed. */
function useThreadScreenLocation(
  ref: ScopedThreadRef,
  overrideMainRef?: ScopedThreadRef | null | undefined,
): ScreenLocation {
  const route = useThreadRouteTarget();
  const mainRef =
    overrideMainRef !== undefined ? overrideMainRef : route?.kind === "server" ? route.threadRef : null;
  const besideState = useRightPanelStore((state) => {
    const active = selectActiveRightPanelSurface(state.byThreadKey, mainRef);
    if (active?.kind === "thread" && active.threadId === ref.threadId) return "beside" as const;
    const panel = selectThreadRightPanelState(state.byThreadKey, mainRef);
    if (
      panel.isOpen &&
      panel.surfaces.some((surface) => surface.kind === "thread" && surface.threadId === ref.threadId)
    ) {
      return "beside-inactive" as const;
    }
    return null;
  });
  if (mainRef?.environmentId !== ref.environmentId) return null;
  if (mainRef.threadId === ref.threadId) return "main";
  return besideState;
}

function ChildRelativeTime({ timestamp }: { readonly timestamp: string | null }) {
  const nowMinute = useNowMinute();
  const m = useMessages();
  if (timestamp === null) return null;
  return (
    <span className="text-[0.71875rem] tabular-nums text-secondary-label">
      {formatCompactRelativeTime(timestamp, m, Date.parse(`${nowMinute}:00.000Z`))}
    </span>
  );
}

function ChildRow({
  node: { shell, children },
  parentRow,
  parentBranch,
  parentWorktreePath,
  inSettled,
  splitBefore,
  onSetSettled,
  onDeleteSideChat,
  activeMainRef,
  onSelectChild,
}: {
  readonly node: ChildNode<EnvironmentThreadShell>;
  readonly parentRow: string;
  readonly parentBranch: string | null;
  readonly parentWorktreePath: string | null;
  readonly inSettled: boolean;
  readonly splitBefore?: boolean | undefined;
  readonly onSetSettled: SetSettled;
  readonly onDeleteSideChat?: DeleteSideChat;
  readonly activeMainRef?: ScopedThreadRef | null | undefined;
  readonly onSelectChild?:
    | ((childRef: ScopedThreadRef, shell: EnvironmentThreadShell) => void)
    | undefined;
}) {
  const gt = useGT();
  const messages = useMessages();
  const navigate = useNavigate();
  const { isOpen, setExpanded } = useAgentTrees();
  const { collapseOthers } = useAgentTreeActions();
  const ref = scopeThreadRef(shell.environmentId, shell.id);
  const key = scopedThreadKey(ref);
  const rowId = `agent:${key}`;
  const screenLocation = useThreadScreenLocation(ref, activeMainRef);
  const expanded = isOpen(key, children);
  const count = inSettled ? children.length : children.filter((child) => !child.settled).length;
  const sideChat = shell.lineage.sideChat === true;
  const isSettled = shell.settledOverride === "settled";
  const settleLabel = isSettled ? gt`Un-settle thread` : gt`Settle thread`;
  const rawWt = shell.worktreePath?.trim() || null;
  const isScratchWt = isScratchWorktreePath(rawWt);
  const normalizedWt = rawWt && !isScratchWt ? rawWt : null;
  const rawParentWt = parentWorktreePath?.trim() || null;
  const normalizedParentWt =
    rawParentWt && !isScratchWorktreePath(rawParentWt) ? rawParentWt : null;
  const visibleBranch = isScratchWt ? null : shell.branch;
  const hasCheckoutInfo = Boolean(visibleBranch || normalizedWt);
  const checkoutDiffers =
    normalizedWt !== normalizedParentWt ||
    (visibleBranch !== null && visibleBranch !== parentBranch);
  const relativeTime =
    sideChat && onSetSettled ? (
      <ChildRelativeTime timestamp={resolveThreadActivityTimestamp(shell)} />
    ) : null;
  const status = inSettled ? (
    relativeTime
  ) : (
    <ChildStatus shell={shell} threadKey={key} fallback={relativeTime} />
  );
  // Side chats are user-initiated conversations; subagents sit one visual step behind.
  const icon = sideChat ? (
    <MessagesSquareIcon aria-hidden className="am-side-icon size-3.5 shrink-0" />
  ) : (
    <BotIcon aria-hidden className="size-3 shrink-0 opacity-60" />
  );

  const handleContextMenu = (event: ReactMouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const api = readLocalApi();
    if (!api) return;
    void (async () => {
      const liveSettled = readThreadShell(ref)?.settledOverride === "settled";
      const copyLinkLabel = gt`Copy link`;
      const collapseOthersLabel =
        copyLinkLabel === "复制链接" ? "折叠其他对话" : "Collapse other sessions";
      const items = [
        { id: "copy-thread", label: copyLinkLabel },
        { id: "open-main", label: gt`Open in main view` },
        ...(sideChat && onSetSettled
          ? [
              {
                id: "toggle-settle",
                label: liveSettled ? gt`Un-settle thread` : gt`Settle thread`,
              },
            ]
          : []),
        { id: "collapse-others", label: collapseOthersLabel },
        ...(sideChat && onDeleteSideChat
          ? [{ id: "delete", label: gt`Delete…`, destructive: true as const }]
          : []),
      ];
      const clicked = await settlePromise(() =>
        api.contextMenu.show(items, { x: event.clientX, y: event.clientY }, contextMenuSourceOf(event)),
      );
      if (clicked._tag === "Failure" || clicked.value === null) return;
      switch (clicked.value) {
        case "copy-thread":
          void copyThreadReference(
            threadChipCopyTarget(ref, shell.title, configuredHostedAppUrl(), messages),
            { notifySuccess: true },
          );
          break;
        case "open-main":
          void navigate({
            to: "/$environmentId/$threadId",
            params: buildThreadRouteParams(ref),
          });
          break;
        case "toggle-settle":
          onSetSettled?.(ref, !liveSettled);
          break;
        case "collapse-others": {
          const keep = new Set<string>();
          if (shell.lineage.rootThreadId) {
            keep.add(scopedThreadKey(scopeThreadRef(ref.environmentId, shell.lineage.rootThreadId)));
          }
          let ancestorId = shell.lineage.parentThreadId;
          let depth = 0;
          while (ancestorId && depth < 16) {
            const ancestorRef = scopeThreadRef(ref.environmentId, ancestorId);
            keep.add(scopedThreadKey(ancestorRef));
            const ancestorShell = readThreadShell(ancestorRef);
            ancestorId = ancestorShell?.lineage.parentThreadId ?? null;
            depth++;
          }
          collapseOthers([...keep]);
          break;
        }
        case "delete":
          onDeleteSideChat?.(ref);
          break;
      }
    })();
  };

  return (
    <li className={splitBefore ? "am-split-before" : undefined}>
      <div
        className={cn(
          "group/child-row relative flex min-w-0 items-center",
          sideChat ? "am-side-row" : "am-sub-row",
        )}
      >
        {children.length > 0 ? (
          <ChildrenToggle
            rowId={rowId}
            title={shell.title}
            expanded={expanded}
            onToggle={() => setExpanded(key, !expanded)}
          />
        ) : null}
        <SharedTooltipTrigger
          side="right"
          disabled={!hasCheckoutInfo}
          label={<CheckoutTooltipBody branch={visibleBranch} worktreePath={normalizedWt} />}
          render={
            <button
              type="button"
              data-sidebar-row={rowId}
              data-sidebar-parent={parentRow}
              aria-current={screenLocation !== null ? "true" : undefined}
              className={cn(
                "flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-md ps-4 pe-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                sideChat ? "h-7" : "h-6",
                screenLocation === "main"
                  ? "bg-sidebar-row-active text-sidebar-foreground not-focus-visible:light:ring-1 not-focus-visible:light:ring-inset not-focus-visible:light:ring-sidebar-border/70 forced-colors:outline-2 forced-colors:outline-solid forced-colors:-outline-offset-2"
                  : screenLocation === "beside"
                    ? "am-beside"
                    : screenLocation === "beside-inactive"
                      ? "am-beside-bg hover:bg-sidebar-row-hover hover:text-foreground"
                      : "hover:bg-sidebar-row-hover hover:text-foreground",
              )}
              onClick={() => {
                if (onSelectChild) {
                  onSelectChild(ref, shell);
                  return;
                }
                void navigate({
                  to: "/$environmentId/$threadId",
                  // A side chat opens as a tab beside its parent, like everywhere else.
                  params: buildThreadRouteParams(resolveThreadOpenRoute(ref, shell.source, false)),
                });
              }}
              onContextMenu={handleContextMenu}
            />
          }
        >
          <span className="flex size-4 shrink-0 items-center justify-center">{icon}</span>
          <span className="min-w-0 flex-1 truncate">{shell.title}</span>
          {hasCheckoutInfo && checkoutDiffers ? (
            <ThreadCheckoutBadge
              branch={visibleBranch}
              worktreePath={normalizedWt}
              maxWidthClassName="max-w-[4.5rem]"
              showTooltip={false}
            />
          ) : null}
          {count > 0 && !expanded ? (
            <span className="am-collapsed-count shrink-0 tabular-nums">{count}</span>
          ) : null}
          {sideChat && onSetSettled ? (
            <span className="flex min-w-4 shrink-0 items-center justify-end group-any-hover/child-row:opacity-0 group-has-[[data-settle]:focus-visible]/child-row:opacity-0">
              {status}
            </span>
          ) : (
            status
          )}
        </SharedTooltipTrigger>
        {sideChat && onSetSettled ? (
          <SharedTooltipTrigger
            side="right"
            label={settleLabel}
            render={
              <button
                type="button"
                data-settle
                aria-label={settleLabel}
                onClick={() => onSetSettled(ref, !isSettled)}
                className="pointer-events-none absolute inset-y-0 end-0 flex cursor-pointer items-center rounded-md ps-1.5 pe-2.5 text-muted-foreground opacity-0 outline-none hover:text-foreground focus-visible:pointer-events-auto focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring group-any-hover/child-row:pointer-events-auto group-any-hover/child-row:opacity-100"
              />
            }
          >
            {isSettled ? <Undo2Icon className="size-3.5" /> : <CheckIcon className="size-3.5" />}
          </SharedTooltipTrigger>
        ) : null}
      </div>
      {children.length > 0 && expanded ? (
        <ChildList
          nodes={children}
          ownerKey={key}
          parentRow={rowId}
          parentBranch={shell.branch}
          parentWorktreePath={normalizedWt}
          inSettled={inSettled}
          onSetSettled={onSetSettled}
          onDeleteSideChat={onDeleteSideChat}
          activeMainRef={activeMainRef}
          onSelectChild={onSelectChild}
        />
      ) : null}
    </li>
  );
}

/** The status icons of session rows: a dashed ring at work, a check for a result not opened yet. */
function ChildStatus({
  shell,
  threadKey,
  fallback,
}: {
  readonly shell: EnvironmentThreadShell;
  readonly threadKey: string;
  readonly fallback?: ReactNode;
}) {
  const gt = useGT();
  const localLastVisitedAt = useUiStateStore((state) => state.threadLastVisitedAtById[threadKey]);
  const thread = {
    ...shell,
    lastVisitedAt: resolveThreadLastVisitedAt(shell.lastVisitedAt, localLastVisitedAt),
  };
  const [Icon, label, className] = (() => {
    switch (resolveThreadListRowStatus(thread)) {
      case "preparing":
      case "working":
        return [
          CircleDashedIcon,
          gt({ context: "thread status" })`Working`,
          "text-info-foreground",
        ] as const;
      case "waiting":
        return [
          CircleDotDashedIcon,
          gt({ context: "thread status" })`Waiting`,
          "text-muted-foreground",
        ] as const;
      case "approval":
      case "input":
      case "action":
      case "request":
        return [MessageCircleQuestionIcon, gt`Needs you`, "text-warning-foreground"] as const;
      case "connecting":
      case "reconnecting":
      case "offline":
        return [UnplugIcon, gt`Offline`, "text-muted-foreground"] as const;
      case "limited":
      case "failed":
        return [
          CircleAlertIcon,
          gt({ context: "thread status" })`Failed`,
          "text-error-foreground",
        ] as const;
      case "ready":
        return hasUnseenCompletion(thread)
          ? ([
              CircleCheckIcon,
              gt({ context: "thread status" })`Done`,
              "text-success-foreground",
            ] as const)
          : [null, "", ""];
    }
  })();
  return Icon === null ? (
    <>{fallback ?? null}</>
  ) : (
    <Icon role="img" aria-label={label} className={cn("size-3.5 shrink-0", className)} />
  );
}
