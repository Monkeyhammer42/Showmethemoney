import fs from "node:fs";
import path from "node:path";
import express, { type Express } from "express";
import cors from "cors";
import router from "./routes";

const app: Express = express();

app.disable("x-powered-by");
app.set("trust proxy", 1); // behind a host's load balancer (Render, Railway, Fly…)
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api", router);

/**
 * Production: serve the built website from the same server, so the whole app is one
 * service on one URL. Set WEB_DIST_DIR (default: artifacts/web/dist/public from the repo root).
 * In development the Vite dev server serves the website instead and this is skipped.
 */
/**
 * Temporary: a preview of the separate watchdog site at /watchdog-preview/, until it gets its own address.
 * Not linked from the tracker, and marked so search engines don't list it.
 */
const watchdogDist = path.resolve(process.env.WATCHDOG_DIST_DIR ?? path.join(process.cwd(), "artifacts/watchdog/dist"));
if (fs.existsSync(path.join(watchdogDist, "index.html"))) {
  app.use(
    "/watchdog-preview",
    (_req, res, next) => {
      res.setHeader("X-Robots-Tag", "noindex, nofollow");
      next();
    },
    express.static(watchdogDist, { maxAge: "5m", redirect: true }),
  );
}

const webDist = path.resolve(process.env.WEB_DIST_DIR ?? path.join(process.cwd(), "artifacts/web/dist/public"));
if (fs.existsSync(path.join(webDist, "index.html"))) {
  app.use(express.static(webDist, { index: false, maxAge: "1h" }));
  // Any non-API route returns the single-page app (client-side routing).
  app.get(/^\/(?!api\/).*/, (_req, res) => {
    res.sendFile(path.join(webDist, "index.html"));
  });
}

export default app;
