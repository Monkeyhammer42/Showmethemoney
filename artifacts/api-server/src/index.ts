import app from "./app";

const rawPort = process.env["PORT"] ?? process.env["API_PORT"] ?? "3001";
const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

// Log unexpected errors instead of letting one bad request take the whole site down.
process.on("unhandledRejection", (reason) => {
  console.error("[server] unhandled promise rejection:", reason);
});

// A single unexpected error should be logged, not take the whole site offline.
process.on("uncaughtException", (err) => {
  console.error("[server] uncaught exception (server kept running):", err);
});

// Log memory use every 10 minutes so hosting logs show if it creeps up.
setInterval(() => {
  const m = process.memoryUsage();
  console.log(`[server] memory rss=${Math.round(m.rss / 1048576)}MB heap=${Math.round(m.heapUsed / 1048576)}MB`);
}, 10 * 60 * 1000).unref();

app.listen(port, () => {
  console.log(`Server listening on port ${port}`);
});
