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

app.listen(port, () => {
  console.log(`Server listening on port ${port}`);
});

// Render's free plan puts the site to sleep after 15 idle minutes, and on this service it does
// not wake up again. Visiting our own public URL every 10 minutes keeps it awake.
// Only runs on Render (which sets RENDER_EXTERNAL_URL). Set KEEP_AWAKE=false to turn off.
const publicUrl = process.env.RENDER_EXTERNAL_URL;
if (publicUrl && process.env.KEEP_AWAKE !== "false") {
  setInterval(() => {
    fetch(`${publicUrl}/api/healthz`).catch(() => undefined);
  }, 10 * 60 * 1000);
}
