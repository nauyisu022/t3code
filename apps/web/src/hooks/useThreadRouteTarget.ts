import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useParams } from "@tanstack/react-router";
import { createContext, useContext } from "react";

import { resolveThreadRouteTarget, type ThreadRouteTarget } from "../threadRoutes";

const ThreadRouteTargetOverrideContext = createContext<ThreadRouteTarget | null | undefined>(
  undefined,
);

export const ThreadRouteTargetOverrideProvider = ThreadRouteTargetOverrideContext.Provider;

export function useHasThreadRouteTargetOverride(): boolean {
  return useContext(ThreadRouteTargetOverrideContext) !== undefined;
}

function useThreadRouteIds() {
  const environmentId = useParams({ strict: false, select: (params) => params.environmentId });
  const threadId = useParams({ strict: false, select: (params) => params.threadId });
  return { environmentId, threadId };
}

export function useThreadRouteTarget(): ThreadRouteTarget | null {
  const override = useContext(ThreadRouteTargetOverrideContext);
  const { environmentId, threadId } = useThreadRouteIds();
  const draftId = useParams({ strict: false, select: (params) => params.draftId });
  if (override !== undefined) return override;
  return resolveThreadRouteTarget({ environmentId, threadId, draftId });
}

export function useThreadRouteRef(): ScopedThreadRef | null {
  const target = useThreadRouteTarget();
  return target?.kind === "server" ? target.threadRef : null;
}
