import { defineConfig } from "drizzle-kit";
import { loadEnvFromNearestFile } from "./src/load-env";

loadEnvFromNearestFile();

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL, ensure the database is provisioned");
}

export default defineConfig({
  // Use a glob so drizzle-kit resolves schema files reliably on Windows paths.
  schema: "./src/schema/*.ts",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL,
  },
});
