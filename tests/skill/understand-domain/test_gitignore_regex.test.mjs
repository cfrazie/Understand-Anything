import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const __dirname = dirname(fileURLToPath(import.meta.url));
const script = resolve(
  __dirname,
  '../../../understand-anything-plugin/skills/understand-domain/extract-domain-context.py',
);

describe('extract-domain-context gitignore patterns', () => {
  it('does not compile a crafted .gitignore line as a nested regex', () => {
    const root = mkdtempSync(join(tmpdir(), 'ua-gitignore-'));
    writeFileSync(join(root, '.gitignore'), '(a+)+$\n');
    const result = spawnSync('python3', [
      '-c',
      `
import importlib.util, sys, time
spec = importlib.util.spec_from_file_location("extract_domain", sys.argv[1])
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
patterns = mod.parse_gitignore(mod.Path(sys.argv[2]))
text = "a" * 30
started = time.monotonic()
assert patterns, "pattern should compile"
assert patterns[0].search(text) is None
elapsed = time.monotonic() - started
if elapsed > 1:
    raise SystemExit(f"pattern search took {elapsed:.2f}s")
`,
      script,
      root,
    ], { encoding: 'utf8' });
    rmSync(root, { recursive: true, force: true });
    expect(result.status, result.stderr).toBe(0);
  });

  it('does not scan a quarantined data directory as source', () => {
    const root = mkdtempSync(join(tmpdir(), 'ua-quarantine-'));
    writeFileSync(join(root, 'app.py'), 'print("keep")\n');
    const quarantined = join(root, '.ua.untrusted-20261209T010000Z');
    mkdirSync(quarantined);
    writeFileSync(join(quarantined, 'dropped.py'), 'print("drop")\n');
    const result = spawnSync('python3', [
      '-c',
      `
import importlib.util, sys
spec = importlib.util.spec_from_file_location("extract_domain", sys.argv[1])
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
files = mod.scan_file_tree(mod.Path(sys.argv[2]), [])
print("\\n".join(files))
`,
      script,
      root,
    ], { encoding: 'utf8' });
    rmSync(root, { recursive: true, force: true });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('app.py');
    expect(result.stdout).not.toContain('dropped.py');
  });
});
