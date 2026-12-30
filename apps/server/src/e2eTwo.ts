// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as P from "node:path";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts"; import * as W from "./e2eWs.ts"; import * as F from "./e2eFlow.ts"; import { CASES, lab } from "./e2eStep.ts";
const here = import.meta.dirname;
/** Exact tree of another commit, with the drivers put back. */
export function tree(sha) { const mine = FS.readdirSync(here).filter((n) => /^e2e/.test(n)).map((n) => [n, FS.readFileSync(P.join(here, n))]); const g = (...a) => D.sh("git", a, { env: D.cleanEnv() }); if (g("log", "-1", "--format=%P").includes(sha)) return out(`tree ${sha} is this branch's parent`); g("fetch", "-q", "--depth", "1", "origin", sha); g("checkout", "-q", "-f", "--detach", sha); for (const [n, b] of mine) FS.writeFileSync(P.join(here, n), b); out(`tree ${g("rev-parse", "HEAD").trim()}, changed files ${g("status", "--porcelain", "-uno").trim() || "none"}`); }
const kill = async (a) => { const pid = a.state().pid; D.killTree(a); await K.until(() => !F.alive(pid), 10_000, "server gone"); await sleep(1000); };
async function served(V, c, exe) { const [name, how] = c.split("-"); let l; try { l = await lab(`${V}-${c}`, exe); await CASES[name](l, how); } catch (e) { l?.say(`STOPPED ${String(e.stack ?? e).slice(0, 700)}`); try { l.show("state"); } catch {} } finally { l?.close(); } for (const x of l?.lines ?? ["no lab"]) out(`${V} serve ${c} | ${x}`); }
async function desk(V, name, exe) {
  const l = await lab(`${V}-desk-${name}`, exe), log = (s) => out(`${V} desk ${name} | ${s}`); l.say = log; let a;
  const up = async () => { a = await D.launch(l.dir, l.settings); a.page.setDefaultTimeout(12_000); await K.size(a, 1280, 820); };
  const see = async (n) => { await F.openRun(a.page, a.environmentId, l.home, "job"); await D.png(`${V}-${name}-${n}`, await a.page.screenshot()); log(`screen ${(await F.words(a.page)).slice(0, 400)}`); };
  try {
    if (name === "prep") l.hook(); else { const d = l.dir.replaceAll("\\", "/"); FS.writeFileSync(P.join(l.repo, ".gitattributes"), "*.slow filter=slow\n"); K.git(l.repo, "add", "."); K.git(l.repo, "commit", "-qm", "a"); K.git(l.repo, "config", "filter.slow.clean", `sh -c 'echo x >> ${d}/captures; while [ -e ${d}/holdcp ]; do sleep 0.1; done; cat'`); l.touch("hold"); }
    await up(); await a.onboarded(); await F.past(a.page); await l.cli("project", "add", l.repo);
    if (name === "prep") { await l.start(); await K.until(() => l.has("checkouts"), 40_000, "git worktree add"); }
    else { const t = await l.thread("USERHOLD"); await K.until(() => l.prompts().includes("USERHOLD"), 60_000, "user turn"); await sleep(1000); await l.start(t); await K.until(() => l.runs().length === 2, 30_000, "queued step"); l.touch("holdcp"); FS.writeFileSync(P.join(l.repo, "notes.slow"), "work of the turn\n"); l.rm("hold"); await K.until(() => l.has("captures") && l.runs()[0].s === "completed", 30_000, "capture held"); }
    await sleep(1000); l.show("before"); await kill(a); l.show("app killed"); if (name === "prep") l.touch("go"); else { l.old(); l.show("first turn stored as waiting"); l.rm("holdcp"); }
    await up(); await l.settle(); await sleep(4000); l.show("RESULT after reopening"); await see("reopened");
  } catch (e) { log(`STOPPED ${String(e.stack ?? e).slice(0, 900)}`); try { l.show("state"); await D.png(`${V}-${name}-stopped`, await a.page.screenshot()); } catch {} } finally { try { D.killTree(a); } catch {} l.pid = 0; l.close(); }
}
export async function steps(V, exe, only) { D.build(V); const all = [() => served(V, "prep-kill", exe), () => served(V, "capture-older", exe), () => desk(V, "older", exe), () => desk(V, "prep", exe)]; await Promise.all(all.slice(only ? 1 : 0, only ? 3 : 4).map((f) => f())); }
/** A request without an answer, the app killed, opened again; the scripted agent logs all it can see. */
export async function lost(V) {
  D.build(V); const root = D.tmp("lost"), home = P.join(root, "home"), proj = D.gitRepo(P.join(root, "acme")), by = { createdBy: "user", creationSource: "web" }, T = {}, dirs = { forgets: P.join(root, "forgets"), keeps: P.join(root, "keeps") }; let a, ws;
  const inst = (mode, dir) => ({ driver: "acpRegistry", displayName: mode === "keep" ? "Keeps requests" : "Forgets requests", enabled: true, config: { source: "local", commandPath: process.execPath, commandArgs: [P.join(here, "e2eMem.mjs"), mode, dir] } });
  const settings = { continueThreadsAfterServerUpdate: true, providerInstances: { forgets: inst("lose", dirs.forgets), keeps: inst("keep", dirs.keeps) } };
  const cases = { "contained-lost": ["forgets", "HISTORY explain how to run tests", "run tests"], "contained-kept": ["keeps", "HISTORY explain how to run tests", "run tests"], "plain-lost": ["forgets", "HISTORY hello", "write the report"] };
  for (const d of Object.values(dirs)) FS.mkdirSync(d, { recursive: true }); const silent = (on) => { for (const d of Object.values(dirs)) on ? FS.writeFileSync(P.join(d, "silent"), "") : FS.rmSync(P.join(d, "silent"), { force: true }); };
  const rec = (c) => { const [i] = cases[c]; try { const all = FS.readFileSync(P.join(dirs[i], "prompts.jsonl"), "utf8").trim().split("\n").map(JSON.parse), s = W.recs(home, "provider_threads", T[c]).map((x) => x.nativeThreadRef?.nativeId); return all.filter((x) => s.includes(x.session)); } catch { return []; } };
  const n = (t, x) => t.split(x).length - 1, copies = (c) => { const q = cases[c][2], seen = rec(c).at(-1)?.seen ?? ""; return n(seen, q) - n(seen, `explain how to ${q}`); };
  const runs = (c) => W.recs(home, "runs", T[c]).sort((x, y) => x.ordinal - y.ordinal).map((r) => r.status).join(", ");
  const up = async () => { a = await D.launch(root, settings); a.page.setDefaultTimeout(12_000); await K.size(a, 1100, 720); };
  try {
    await up(); await a.onboarded(); await F.past(a.page); D.addProject(home, proj); const pid = W.projectId(home, proj); ws = await W.connect(home, a.state().origin); const rpc = (p) => ws.call("orchestration.dispatchCommand", p);
    const send = (c, text) => rpc({ type: "message.dispatch", ...by, commandId: W.uid(), threadId: T[c], messageId: W.uid(), text, attachments: [], dispatchMode: { type: "start_immediately" } });
    await Promise.all(Object.keys(cases).map(async (c) => { const [i, first] = cases[c]; T[c] = W.uid(); await rpc({ type: "thread.create", ...by, commandId: W.uid(), threadId: T[c], projectId: pid, title: c.replace("-", " "), titleRenamed: true, modelSelection: { instanceId: i, model: "default" }, runtimeMode: "full-access", interactionMode: "default", branch: null, worktreePath: null }); await send(c, first); await K.until(() => runs(c) === "completed", 60_000, `first answer ${c}`); }));
    silent(true); for (const c in cases) await send(c, cases[c][2]); for (const c in cases) await K.until(() => rec(c).some((x) => x.silent), 30_000, `request at the agent ${c}`); await sleep(1500);
    const had = Object.fromEntries(Object.keys(cases).map((c) => [c, rec(c).length])); ws.close(); await kill(a); silent(false); await up(); for (const c in cases) await K.until(() => rec(c).length > had[c], 45_000); await sleep(4000);
    for (const c in cases) { out(`${V} RESULT ${c}: the agent has the request ${copies(c)} time(s) | prompts after the restart ${JSON.stringify(rec(c).slice(had[c]).map((x) => x.text.slice(-420)))} | turns ${runs(c)}`); await a.go(`#/${a.environmentId}/${T[c]}`); await sleep(1500); await D.png(`${V}-${c}`, await a.page.screenshot()); }
    const again = Object.fromEntries(Object.keys(cases).map((c) => [c, rec(c).length])); await kill(a); await up(); await sleep(8000); for (const c in cases) out(`${V} SECOND restart ${c}: new prompts ${rec(c).length - again[c]}, the agent has it ${copies(c)} time(s) | turns ${runs(c)}`);
  } catch (e) { out(`${V} STOPPED ${String(e.stack ?? e).slice(0, 1200)}`); try { await D.png(`${V}-stopped`, await a.page.screenshot()); } catch {} } finally { try { D.killTree(a); } catch {} }
}
