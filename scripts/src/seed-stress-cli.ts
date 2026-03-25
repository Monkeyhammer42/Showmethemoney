/** Sets SEED_PROFILE=stress then runs the main seed module (cross-platform). */
export {};

process.env.SEED_PROFILE = "stress";
await import("./seed.js");
