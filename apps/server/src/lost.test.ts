// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, freePort } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as W from "./e2eWs.ts";
it("saved and lost requests, scripted agent", async () => { D.os(); W.dropGitEnv();
  for (const SIG of ["SIGTERM", "SIGKILL"]) { const R = D.tmp("matrix"); FS.copyFileSync(P.join(import.meta.dirname, "e2eMatrixAgent.mjs"), P.join(R, "agent.mjs")); D.gitRepo(P.join(R, `demo-${D.LABEL}`));
    await new Promise(async (done) => { const c = CP.spawn(process.execPath, [P.join(import.meta.dirname, "e2eScripted.mjs"), D.LABEL, D.repo, String(await freePort()), "0"], { env: D.cleanEnv({ RIG: R, SIG }), stdio: ["ignore", "pipe", "pipe"] }); let t = ""; c.stdout.on("data", (d) => (t += d)); c.stderr.on("data", (d) => (t += d)); const k = setTimeout(() => c.kill("SIGKILL"), 400_000); c.on("exit", (code) => { clearTimeout(k); for (const l of t.trim().split("\n")) out(`${D.LABEL} ${SIG} ${l}`); out(`${D.LABEL} ${SIG} exit ${code}`); done(); }); });
  } }, 1_000_000);
