# Production image: builds the website + API and serves both from one Node server.
# Works on any container host (Render, Railway, Fly.io, a VPS with Docker…).
#   docker build -t uk-political-tracker .
#   docker run -p 8080:8080 --env-file .env uk-political-tracker
FROM node:22-slim AS build
WORKDIR /app
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm run build:prod
# Temporary preview of the watchdog site at /watchdog-preview/. If a story breaks a rule, the preview shows
# a page listing the problems instead. If the build fails outright, the tracker still deploys.
RUN WATCHDOG_BASE=/watchdog-preview WATCHDOG_SHOW_PROBLEMS=1 pnpm --filter @workspace/watchdog build || (test -f artifacts/watchdog/dist/index.html || (echo "watchdog preview not built" && rm -rf artifacts/watchdog/dist && mkdir -p artifacts/watchdog/dist))

# "full": everything, including the importers and database tools. Used by the VPS setup
# (deploy/vps) to run imports and schema updates:
#   docker run --env-file .env <image> pnpm db:push
FROM node:22-slim AS full
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080
RUN corepack enable
COPY --from=build /app /app
EXPOSE 8080
CMD ["node", "artifacts/api-server/dist/index.cjs"]

# Default (last) stage: just the built website and server (a few MB instead of ~700 MB),
# so hosts like Render can start or wake it quickly. The server bundle needs no node_modules.
FROM node:22-slim AS run
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080
COPY --from=build /app/artifacts/api-server/dist /app/artifacts/api-server/dist
COPY --from=build /app/artifacts/web/dist /app/artifacts/web/dist
COPY --from=build /app/artifacts/watchdog/dist /app/artifacts/watchdog/dist
EXPOSE 8080
CMD ["node", "artifacts/api-server/dist/index.cjs"]
