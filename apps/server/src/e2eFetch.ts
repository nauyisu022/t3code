// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as Net from "node:net"; import * as OS from "node:os"; import * as P from "node:path";
const WIN = process.platform === "win32", dir = import.meta.dirname, bin = P.join(dir, "bin.ts"), core = P.join(dir, "vcs", "GitVcsDriverCore.ts");
const put = (t) => { for (let i = 0; ; i++) { try { FS.writeSync(1, t); return; } catch (e) { if (e.code !== "EAGAIN" || i > 400) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10); } } };
const out = (s) => put(`E2E ${s}\n`), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (const k of Object.keys(process.env)) if (/^GIT_/i.test(k)) delete process.env[k];
const env = (extra) => { const e = { ...process.env, T3CODE_TELEMETRY_ENABLED: "0", DO_NOT_TRACK: "1", ...extra }; for (const k of ["VITEST", "NODE_ENV", "T3CODE_PORT", "T3CODE_HOST", "T3CODE_HOME", "NODE_OPTIONS"]) delete e[k]; return e; };
const id = ["-c", "user.email=demo@example.invalid", "-c", "user.name=demo"];
const git = (cwd, ...a) => { const r = CP.spawnSync("git", [...id, ...a], { cwd, encoding: "utf8" }); if (r.status) throw new Error(`git ${a.join(" ")}: ${r.stderr}`); return r.stdout.trim(); };
const port = () => new Promise((res) => { const s = Net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); });
async function start(home, trace) {
  FS.mkdirSync(P.join(home, "userdata"), { recursive: true }); FS.mkdirSync(trace, { recursive: true });
  FS.writeFileSync(P.join(home, "userdata", "settings.json"), JSON.stringify({ automaticGitFetchInterval: 5000 }));
  const p = await port(), state = P.join(home, "userdata", "server-runtime.json"); let text = "";
  const child = CP.spawn(process.execPath, [bin, "--base-dir", home, "--host", "127.0.0.1", "--port", String(p), "--no-browser", "--log-level", "info"], { env: env({ GIT_TRACE2_EVENT: trace }), cwd: P.dirname(home), stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", (d) => (text += d)); child.stderr.on("data", (d) => (text += d));
  const origin = `http://127.0.0.1:${p}`;
  for (let i = 0; ; i++) { if (child.exitCode !== null || i > 480) throw new Error("no start: " + text.slice(-3000)); if (FS.existsSync(state)) { try { if ((await fetch(`${origin}/.well-known/t3/environment`)).ok) break; } catch {} } await sleep(250); }
  const pair = CP.spawnSync(process.execPath, [bin, "pair", "--base-dir", home], { env: env({}), cwd: P.dirname(home), encoding: "utf8" });
  const token = /#token=([^\s\x1b]+)/.exec(pair.stdout + pair.stderr)?.[1]; if (!token) throw new Error("pair failed");
  const r = await fetch(`${origin}/api/auth/browser-session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ credential: decodeURIComponent(token) }) });
  if (!r.ok) throw new Error(`session ${r.status}`);
  const ws = new WebSocket(`${origin.replace(/^http/, "ws")}/ws?orchestrationProtocol=2`, { headers: { cookie: r.headers.get("set-cookie").split(";")[0] } });
  await new Promise((res, no) => { ws.onopen = res; ws.onerror = (e) => no(new Error("ws " + e.message)); });
  let n = 0; const live = new Map(), send = (m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
  ws.onmessage = (e) => { const d = JSON.parse(String(e.data)); for (const m of Array.isArray(d) ? d : [d]) { if (m._tag === "Ping") send({ _tag: "Pong" }); else if (m._tag === "Chunk") send({ _tag: "Ack", requestId: m.requestId }); else if (m._tag === "Exit") { const h = live.get(String(m.requestId)); live.delete(String(m.requestId)); if (h) h(m.exit); else if (m.exit._tag !== "Success") out("stream ended " + JSON.stringify(m.exit).slice(0, 300)); } else if (m._tag === "Defect") out("defect " + JSON.stringify(m).slice(0, 300)); } };
  const timers = [setInterval(() => send({ _tag: "Ping" }), 5000)];
  const ask = (tag, payload) => new Promise((res) => { const q = String(++n); live.set(q, res); send({ _tag: "Request", id: q, tag, payload, headers: [] }); });
  const watch = async (dirs) => {
    const report = () => ask("server.reportClientActivity", { clientId: "e2e", clientKind: "web", visible: true, focused: true, recentlyInteracted: true, scopes: dirs.map((cwd) => ({ type: "vcs-status", cwd })), observedAt: new Date().toISOString() });
    const x = await report(); if (x._tag !== "Success") throw new Error("activity " + JSON.stringify(x).slice(0, 500)); timers.push(setInterval(report, 10_000));
    for (const cwd of dirs) send({ _tag: "Request", id: String(++n), tag: "subscribeVcsStatus", payload: { cwd }, headers: [] });
  };
  const refs = async (cwd) => { const x = await ask("vcs.listRefs", { cwd }); return x._tag === "Success" ? JSON.stringify(x.value) : "ERR " + JSON.stringify(x).slice(0, 300); };
  const stop = async () => { timers.forEach(clearInterval); ws.close(); if (child.exitCode !== null) return; const gone = new Promise((r) => child.once("exit", r)); if (WIN) CP.spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"]); else child.kill("SIGTERM"); await Promise.race([gone, sleep(8000)]); if (child.exitCode === null && !WIN) child.kill("SIGKILL"); await sleep(500); };
  return { home, trace, watch, refs, stop, text: () => text };
}
const traces = (trace) => FS.readdirSync(trace).map((f) => { let args = [], code = null, hook = [], errors = [], t = 0; for (const l of FS.readFileSync(P.join(trace, f), "utf8").split("\n")) { if (!l) continue; let e; try { e = JSON.parse(l); } catch { continue; } if (e.event === "start" && !args.length) { args = e.argv; t = Date.parse(e.time); } if (e.event === "exit" && !e.sid.includes("/")) code = e.code; if (e.event === "child_start" && e.child_class === "hook") hook.push(e.argv[0]); if (e.event === "error") errors.push(e.msg); } return { args, code, hook, errors, t }; });
/** One background fetch is the run that moves refs, or the dry run before it. */
const fetches = (trace) => traces(trace).filter((x) => x.args.includes("fetch") && x.args.includes("--no-write-fetch-head"));
const isHooked = (x) => x.args.some((a) => a.startsWith("core.hooksPath=") && /fetch-hooks|tmp_objdir/.test(a)), isDry = (x) => x.args.includes("--dry-run");
const summary = (list) => { const main = list.filter((x) => isHooked(x) || isDry(x)), bad = list.filter((x) => x.code !== 0 && x.code !== null); return { fetches: main.length, withHook: main.filter(isHooked).length, dryRun: main.filter(isDry).length, unfinished: list.filter((x) => x.code === null).length, failed: bad.length, hookFiles: new Set(list.flatMap((x) => x.hook)).size, errors: [...new Set(bad.flatMap((x) => x.errors).map((e) => String(e).replace(/[0-9a-f]{12,}/g, "<id>").replace(/([A-Za-z]:)?[\\/][^'"\s]*[\\/]/g, "…/").slice(0, 160)))].slice(0, 8) }; };
function repos(root, count) {
  return Array.from({ length: count }, (_, i) => { const bare = P.join(root, `r${i}.git`), seed = P.join(root, `s${i}`), work = P.join(root, `w ${i} é'q`); git(root, "init", "-q", "--bare", "-b", "main", bare); git(root, "init", "-q", "-b", "main", seed); FS.writeFileSync(P.join(seed, "a"), "0"); git(seed, "add", "."); git(seed, "commit", "-qm", "0"); git(seed, "push", "-q", bare, "main"); git(root, "clone", "-q", bare, work); return { bare, seed, work, n: 0 }; });
}
const advance = (r, branch = "main") => { r.n++; FS.writeFileSync(P.join(r.seed, "a"), String(r.n) + Math.random()); git(r.seed, "commit", "-qam", String(r.n)); git(r.seed, "push", "-q", r.bare, `HEAD:refs/heads/${branch}`); };
const behind = (r, ref = "main") => { const t = CP.spawnSync("git", ["rev-parse", `refs/remotes/origin/${ref}`], { cwd: r.work, encoding: "utf8" }).stdout.trim(); return t !== git(r.bare, "rev-parse", ref); };
const until = async (f, ms) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(400)) if (await f()) return true; return false; };
const use = (v) => FS.copyFileSync(P.join(dir, `e2e-${v}.txt`), core);
const fsck = (list) => list.filter((r) => CP.spawnSync("git", ["fsck", "--connectivity-only"], { cwd: r.work }).status !== 0).length;
const leftovers = (list) => list.flatMap((r) => FS.readdirSync(P.join(r.work, ".git", "objects")).filter((n) => n.startsWith("tmp_objdir"))).length;
export { out, use };
const place = (n) => FS.realpathSync.native(FS.mkdtempSync(P.join(OS.tmpdir(), `e2e ${n} `))), fwd = (p) => p.replaceAll("\\", "/");
const hookOf = (s) => { const top = P.join(s.home, "userdata", "fetch-hooks"); return P.join(top, FS.readdirSync(top).find((n) => /^[0-9a-f]{16}$/.test(n)), "reference-transaction"); };
const stamp = (f) => { try { const x = FS.lstatSync(f, { bigint: true }); return `${x.ino}:${x.mtimeNs}:${x.ctimeNs}`; } catch (e) { return e.code; } };
/** One server, many clones, a push to every remote every 3 s. */
export async function many(v, goal, up) {
  const root = place("many"), list = repos(root, 12), s = await start(P.join(root, "home a"), P.join(root, "trace")); up();
  try { await s.watch(list.map((r) => r.work)); const from = Date.now(); let first; while (summary(fetches(s.trace)).fetches < goal && Date.now() - from < 150_000) { for (const r of list) advance(r); await sleep(3000); if (v === "head") try { first ??= stamp(hookOf(s)); } catch {} }
    const caught = await until(() => list.every((r) => !behind(r)), 90_000); await sleep(2500); const same = v === "head" ? stamp(hookOf(s)) === first : "no shared file"; await s.stop(); const x = summary(fetches(s.trace));
    out(`MANY ${v} ${JSON.stringify({ ...x, seconds: Math.round((Date.now() - from) / 1000), caughtUp: caught, fsckBad: fsck(list), newestCommitMissing: list.filter((r) => CP.spawnSync("git", ["cat-file", "-e", git(r.bare, "rev-parse", "main")], { cwd: r.work }).status !== 0).length, privateFoldersLeft: leftovers(list), hookFileUntouched: same })}`);
  } finally { await s.stop(); }
}
const lock = async (f) => { const c = CP.spawn("powershell", ["-NoProfile", "-Command", `$h=[IO.File]::Open('${f.replaceAll("'", "''")}','Open','Read','None'); 'locked'; [void][Console]::In.ReadLine(); $h.Close()`], { stdio: ["pipe", "pipe", "inherit"] }); await new Promise((r, no) => { c.stdout.once("data", r); c.once("exit", () => no(new Error("lock failed"))); }); return () => new Promise((r) => { c.once("exit", r); c.stdin.end("\n"); }); };
const acl = (dir, ...a) => { const r = CP.spawnSync("icacls", [dir, ...a], { encoding: "utf8" }); if (r.status) throw new Error(`icacls ${r.stdout}${r.stderr}`); };
/** Holds one background fetch inside the remote's upload-pack: Git has its hook folder already and has not run the hook. */
export async function held(v, way, up) {
  const root = place("held"), list = repos(root, way === "replaced by another fetch" ? 2 : 1), [r, other] = list, hold = P.join(root, "hold"), mark = P.join(root, "held"), gate = P.join(root, "gate.sh"), say = (m) => out(`HELD ${v} | ${way} | ${m}`);
  FS.writeFileSync(gate, `if [ -n "$T3CODE_FETCHED_OBJECTS" ] && [ -e '${fwd(hold)}' ]; then echo x >> '${fwd(mark)}'; i=0; while [ -e '${fwd(hold)}' ] && [ $i -lt 100 ]; do sleep 0.1; i=$((i+1)); done; fi\nexec git upload-pack "$@"\n`);
  git(r.work, "config", "remote.origin.uploadpack", `sh '${fwd(gate)}'`); const full = way.includes("folder refuses"), pack = P.join(r.work, ".git", "objects", "pack"); if (full) { git(r.work, "config", "fetch.unpackLimit", "1"); FS.mkdirSync(pack, { recursive: true }); }
  let s, free; try { s = await start(P.join(root, "home a"), P.join(root, "trace")); up(); await s.watch(list.map((x) => x.work)); for (const x of list) advance(x); if (!(await until(() => list.every((x) => !behind(x)), 90_000))) throw new Error("first fetch never came"); await sleep(1500); await s.refs(r.work); const hook = hookOf(s), was = stamp(hook);
    FS.writeFileSync(hold, ""); advance(r, "fresh"); git(r.seed, "push", "-q", r.bare, "HEAD:refs/heads/main"); const tip = git(r.bare, "rev-parse", "main"); if (!(await until(() => FS.existsSync(mark), 90_000))) throw new Error("no fetch was held"); const at = Date.now();
    if (way.startsWith("deleted")) FS.rmSync(hook); if (full) acl(pack, "/deny", "*S-1-1-0:(WD,AD)"); if (way.startsWith("locked")) free = await lock(hook); if (other) { FS.rmSync(hook); advance(other); if (!(await until(() => !behind(other), 60_000))) throw new Error("the other fetch never came"); }
    say(`hook file changed while the fetch was held: ${stamp(hook) !== was} (${FS.existsSync(hook) ? "there" : "gone"})`); FS.rmSync(hold);
    const has = () => CP.spawnSync("git", ["cat-file", "-e", tip], { cwd: r.work }).status === 0, look = async (n) => { const x = summary(fetches(s.trace).filter((f) => f.t >= at - 8000)); say(`${n}: branch moved ${!behind(r)}, its commit in the clone ${has()}, new branch listed ${(await s.refs(r.work)).includes("fresh")}, private folders ${leftovers([r])}, git fsck problems ${fsck([r])}, fetches with hook ${x.withHook}, dry run ${x.dryRun}, failed ${x.failed} ${JSON.stringify(x.errors)}`); };
    const moved = await until(() => !behind(r), way.startsWith("locked") ? 8000 : 40_000); await sleep(1800); await look(moved ? "right after" : "8 s later");
    if (full) { const dirs = FS.readdirSync(P.join(r.work, ".git", "objects")).filter((n) => n.startsWith("tmp_objdir")); say(`commit found in a kept private folder ${dirs.some((d) => CP.spawnSync("git", ["cat-file", "-e", tip], { cwd: r.work, env: { ...process.env, GIT_ALTERNATE_OBJECT_DIRECTORIES: `"${fwd(P.join(r.work, ".git", "objects", d)).replaceAll('"', '\\"')}"` } }).status === 0)}`); acl(pack, "/remove:d", "*S-1-1-0"); await until(has, 100_000); await sleep(3000); await look("folder writable again"); }
    if (free) { await until(() => !behind(r), 100_000); await sleep(1500); await look("still locked, next poll"); await free(); free = null; }
    const n = fetches(s.trace).length; advance(r); const ok = await until(() => !behind(r), 100_000); await sleep(2000); const x = summary(fetches(s.trace).slice(0).sort((a, b) => a.t - b.t).slice(n)); say(`next push: caught up ${ok}, with hook ${x.withHook}, dry run ${x.dryRun}, failed ${x.failed}, hook file there ${FS.existsSync(hook)}, private folders ${leftovers([r])}, git fsck problems ${fsck([r])}`);
  } catch (e) { say(`STOPPED ${String(e.stack ?? e).slice(0, 900)}`); up(); } finally { try { if (full) acl(pack, "/remove:d", "*S-1-1-0"); } catch {} if (free) await free(); await s?.stop(); }
}
