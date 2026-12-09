#!/usr/bin/env node
/**
 * CLI for trusted-metadata.mjs.
 *
 *   node project-metadata.mjs <projectRoot> --inspect
 *   node project-metadata.mjs <projectRoot> --trust-existing
 *   node project-metadata.mjs <projectRoot> --quarantine
 *   node project-metadata.mjs <projectRoot> --print commit
 *   node project-metadata.mjs <projectRoot> --trust-existing --print data-dir
 *   node project-metadata.mjs <projectRoot> --trust-existing --write-language <code>
 *
 * Exit 0: safe to continue. Exit 2: ask the user before reusing an existing
 * data directory. Exit 1: symlink or other refusal. A repository config.json
 * cannot turn auto-update on through this tool.
 */
import { runCli } from './trusted-metadata.mjs';

try {
  process.exit(runCli(process.argv.slice(2)));
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exit(1);
}
