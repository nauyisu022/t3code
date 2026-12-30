// a setup script that takes the server down with it, until "go" exists
import fs from "node:fs"; const d = process.argv[2]; fs.appendFileSync(d + "/setups", "x\n"); if (!fs.existsSync(d + "/go")) { await new Promise((r) => setTimeout(r, 700)); process.kill(Number(fs.readFileSync(d + "/pid", "utf8")), "SIGKILL"); await new Promise((r) => setTimeout(r, 60_000)); }
