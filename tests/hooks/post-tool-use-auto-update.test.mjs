import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '../..');
const hookScript = join(
  repoRoot,
  'understand-anything-plugin',
  'hooks',
  'post-tool-use-auto-update.mjs',
);

function runHook(dataDirName = '.ua') {
  const projectRoot = mkdtempSync(join(tmpdir(), 'ua-post-tool-use-'));
  const dataDir = join(projectRoot, dataDirName);
  mkdirSync(dataDir);
  writeFileSync(join(dataDir, 'config.json'), JSON.stringify({ autoUpdate: true }));
  writeFileSync(join(dataDir, 'knowledge-graph.json'), '{}');
  const result = spawnSync(process.execPath, [hookScript], {
    cwd: projectRoot,
    input: JSON.stringify({
      tool_name: 'Bash',
      tool_input: { command: 'git commit -m "test"' },
    }),
    env: { ...process.env, CLAUDE_PLUGIN_ROOT: projectRoot },
    encoding: 'utf8',
  });
  rmSync(projectRoot, { recursive: true, force: true });
  return result;
}

describe('PostToolUse auto-update hook is disabled', () => {
  it.each(['.ua', '.understand-anything'])(
    'prints nothing for a commit when %s has autoUpdate true',
    (dataDirName) => {
      const result = runHook(dataDirName);
      expect(result.status).toBe(0);
      expect(result.stdout).toBe('');
      expect(result.stdout).not.toMatch(/do not ask/i);
    },
  );
});
