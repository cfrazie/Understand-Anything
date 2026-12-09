import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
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

  it('refuses a piped invocation', () => {
    const result = spawnSync('bash', ['-c', 'cat "$1" | bash -s -- --help', 'bash', installSh], {
      encoding: 'utf8',
    });
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}${result.stderr}`).toMatch(/pipe|SAFE-USE/i);
  });
});
