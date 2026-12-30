// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import { it } from "vite-plus/test"; import * as F from "./e2eFetch.ts";
const WAYS = ["left alone", "deleted", "deleted and the pack folder refuses files", "locked by another program", "replaced by another fetch"];
it("background fetches share one hook file", async () => { F.out(`node ${process.version} ${CP.spawnSync("git", ["--version"], { encoding: "utf8" }).stdout.trim()}`);
  // the source file is swapped only after every server of the version before has started
  const wave = async (jobs) => { const all = []; for (const [v, fs] of jobs) { F.use(v); await Promise.all(fs.map((f) => new Promise((up) => { all.push(f(up).catch((e) => { F.out(`ERROR ${v} ${String(e.stack ?? e).slice(0, 900)}`); up(); })); }))); } await Promise.all(all); };
  await wave(["base", "head"].map((v) => [v, [(up) => F.many(v, 60, up)]]));
  await wave(["before", "head"].map((v) => [v, WAYS.map((w) => (up) => F.held(v, w, up))]));
  F.out("DONE");
}, 2_000_000);
