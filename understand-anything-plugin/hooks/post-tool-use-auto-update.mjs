/**
 * PostToolUse hook — disabled in this fork.
 *
 * This file used to tell an agent to update the knowledge graph without
 * asking after git commit, merge, cherry-pick, or rebase. It now prints
 * nothing and exits 0, regardless of stdin or .ua/config.json.
 */
process.exit(0);
