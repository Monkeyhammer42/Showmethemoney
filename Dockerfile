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

FROM node:22-slim AS run
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080
RUN corepack enable
# Keep the full workspace so the same image can also run imports / schema updates:
#   docker run --env-file .env uk-political-tracker pnpm db:push
#   docker run --env-file .env uk-political-tracker pnpm --filter @workspace/scripts import:ec
COPY --from=build /app /app
EXPOSE 8080
# Keep memory under the free plan limit (512 MB) so the host never kills the server.
CMD ["node", "--max-old-space-size=320", "artifacts/api-server/dist/index.cjs"]
