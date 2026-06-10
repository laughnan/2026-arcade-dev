#!/usr/bin/env -S node --import tsx
import "dotenv/config";
import { fileURLToPath } from "node:url";
import { runCli } from "./run";

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  runCli().then(
    (code) => process.exit(code),
    (error: unknown) => {
      console.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
      process.exit(1);
    },
  );
}

export { parseArgs } from "./args";
export { runCli } from "./run";
