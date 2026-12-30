// asks this server to stop the way its own restart does on Windows (server.ts, layerServerRestart)
import fs from "node:fs";
const f = process.env.E2E_STOP; const t = setInterval(() => { if (f && fs.existsSync(f)) { clearInterval(t); fs.rmSync(f, { force: true }); process.emit("SIGTERM"); } }, 50); t.unref();
