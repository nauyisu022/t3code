import fs from "node:fs"; const d = process.argv[2]; fs.appendFileSync(d + "/setups", "x\n"); while (!fs.existsSync(d + "/go")) await new Promise((r) => setTimeout(r, 100));
