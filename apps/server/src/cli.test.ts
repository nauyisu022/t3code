// @ts-nocheck -- throwaway e2e proof: the built t3 command, refused tracked folders, head then base in one run
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep, freePort } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts";
it("t3 project add with a refused folder", async () => {
  D.os(); const src = P.join(D.server, "src/project/ProjectService.ts"), bin = P.join(D.server, "dist/bin.mjs"), head = FS.readFileSync(src, "utf8"), base = FS.readFileSync(P.join(import.meta.dirname, "e2eBaseProject.txt"), "utf8");
  for (const [name, code] of [["head", head], ["base", base]]) {
    FS.writeFileSync(src, code); FS.rmSync(P.join(D.server, "dist"), { recursive: true, force: true }); const t = Date.now(); D.sh("vp", ["pack"], { cwd: D.server, shell: true, env: D.cleanEnv() }); out(`${name} built in ${Date.now() - t} ms, marked as readable ${code.includes("CliError.userMessage")}`);
    const R = K.tmp("cli"), data = P.join(R, "data"), box = P.join(R, "box"), env = { HOME: R, PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, LANG: "en_US.UTF-8", T3CODE_TELEMETRY_ENABLED: "0", DO_NOT_TRACK: "1" }; for (const d of ["proj", "two", "tracked"]) FS.mkdirSync(P.join(box, d), { recursive: true }); FS.mkdirSync(data);
    const run = (label, ...a) => { const r = CP.spawnSync(process.execPath, [bin, ...a, "--base-dir", data], { cwd: R, env, encoding: "utf8", timeout: 60_000 }); const all = (r.stdout + r.stderr).replace(/\x1b\[[0-9;]*m/g, "").replaceAll(R, "~"), i = all.search(/ERROR|Added/); out(`${name} RESULT ${label}: exit ${r.status}, ${(all.match(/^\s+at /gm) ?? []).length} trace lines, text ${JSON.stringify(all.slice(Math.max(0, i)).split("\n").filter((l) => l.trim()).slice(0, 4).map((l) => l.slice(0, 170)))}`); };
    const b = (n) => P.join(box, n);
    run("no server, mistyped --track", "project", "add", b("proj"), "--track", b("trackd")); run("no server, --track itself", "project", "add", b("proj"), "--track", b("proj")); run("no server, --track parent", "project", "add", b("proj"), "--track", box); run("no server, valid --track", "project", "add", b("proj"), "--track", b("tracked"));
    const port = await freePort(); let log = ""; const c = CP.spawn(process.execPath, [bin, "serve", "--base-dir", data, "--host", "127.0.0.1", "--port", String(port)], { cwd: R, env, stdio: ["ignore", "pipe", "pipe"] }); c.stdout.on("data", (d) => (log += d)); c.stderr.on("data", (d) => (log += d));
    const up = await K.until(async () => { try { return (await fetch(`http://127.0.0.1:${port}/.well-known/t3/environment`)).ok; } catch { return false; } }, 40_000); if (!up) out(`${name} STOPPED server: ${log.slice(-500)}`); else { run("server running, mistyped --track", "project", "add", b("two"), "--track", b("trackd")); run("server running, valid --track", "project", "add", b("two"), "--track", b("tracked")); }
    const gone = new Promise((r) => c.once("exit", r)); c.kill("SIGTERM"); await Promise.race([gone, sleep(6000)]); try { c.kill("SIGKILL"); } catch {}
  }
  FS.writeFileSync(src, head); out("done");
}, 900_000);
