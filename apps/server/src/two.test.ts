// @ts-nocheck -- throwaway e2e proof
import { it } from "vite-plus/test"; import { out } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts"; import * as W from "./e2eWs.ts"; import * as T from "./e2eTwo.ts";
it("two pull requests across a restart", async () => { D.os(); W.dropGitEnv(); const exe = await K.claudeExe();
  for (const x of K.LABEL.split(",")) { const [v, sha] = x.split("="); try { T.tree(sha); if (v.startsWith("60651")) await T.lost(v); else await T.steps(v, exe, v.endsWith("mid")); } catch (e) { out(`${v} STOPPED ${String(e.stack ?? e).slice(0, 1200)}`); } }
}, 2_000_000);
