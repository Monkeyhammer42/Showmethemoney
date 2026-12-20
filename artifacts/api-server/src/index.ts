import app from "./app";
import { ensureNewTables } from "@workspace/db";

const rawPort = process.env["PORT"] ?? process.env["API_PORT"] ?? "3001";
const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

// Log unexpected errors instead of letting one bad request take the whole site down.
process.on("unhandledRejection", (reason) => {
  console.error("[server] unhandled promise rejection:", reason);
});

ensureNewTables().catch((e) => console.error("[server] could not make new tables:", e instanceof Error ? e.message : e));

app.listen(port, () => {
  console.log(`Server listening on port ${port}`);
});
