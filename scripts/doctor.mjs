import { getEngineHealth } from "../api/engine.mjs";

const health = await getEngineHealth();
console.log(JSON.stringify(health, null, 2));
if (!health.ready) process.exitCode = 1;
