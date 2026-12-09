import { spawnSync } from 'node:child_process';
import { lstatSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const installSh = resolve(repoRoot, 'install.sh');

describe('install.sh stays on the reviewed checkout', () => {
  it('does not clone or pull', () => {
    const text = readFileSync(installSh, 'utf8');
    expect(text).not.toContain('git clone');
    expect(text).not.toContain('git pull');
    expect(text).not.toContain('curl -fsSL');
    expect(text).toContain('does not support curl | bash');
    expect(text).toContain('PINNED_BASE');
  });

  it('refuses --update', () => {
    const result = spawnSync('bash', [installSh, '--update'], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}${result.stderr}`).toMatch(/security review/i);
  });

  it('copies the plugin for Claude Code instead of symlinking it', () => {
    const home = mkdtempSync(join(tmpdir(), 'ua-claude-home-'));
    const result = spawnSync('bash', [installSh, 'claude'], {
      cwd: repoRoot,
      env: { ...process.env, HOME: home },
      encoding: 'utf8',
    });
    const dest = join(home, '.claude', 'plugins', 'understand-anything');
    try {
      expect(result.status, result.stderr).toBe(0);
      expect(lstatSync(dest).isSymbolicLink()).toBe(false);
      expect(readFileSync(join(dest, '.claude-plugin', 'plugin.json'), 'utf8')).toContain('understand-anything');
      expect(readFileSync(join(dest, '.fork-pinned-base'), 'utf8').trim()).toBe(
        readFileSync(join(repoRoot, 'PINNED_BASE'), 'utf8').trim(),
      );
      expect(result.stdout).toContain('--plugin-dir');
      expect(result.stdout).not.toContain('marketplace add');
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('refuses a piped invocation', () => {
    const result = spawnSync('bash', ['-c', 'cat "$1" | bash -s -- --help', 'bash', installSh], {
      encoding: 'utf8',
    });
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}${result.stderr}`).toMatch(/pipe|SAFE-USE/i);
  });
});
