/**
 * Read Understand Anything metadata that a repository can commit
 * (.ua/ and .understand-anything/) without letting those values become
 * shell commands or unchecked prompt text.
 *
 * gitCommitHash is returned only after `git rev-parse --verify --end-of-options`.
 * outputLanguage is returned only from the allowlist below. The language
 * directive is a fixed sentence that names that allowlisted code. Raw
 * config and meta values are never copied into the result.
 */
import { spawnSync } from 'node:child_process';
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';

export const DATA_DIR_NAMES = ['.understand-anything', '.ua'];

export const ALLOWED_LANGUAGES = {
  en: 'English',
  zh: 'Chinese (Simplified)',
  'zh-TW': 'Chinese (Traditional)',
  ja: 'Japanese',
  ko: 'Korean',
  ru: 'Russian',
  vi: 'Vietnamese',
};

const FRIENDLY_LANGUAGES = {
  english: 'en',
  en: 'en',
  chinese: 'zh',
  'simplified chinese': 'zh',
  zh: 'zh',
  'zh-cn': 'zh',
  'zh_cn': 'zh',
  'traditional chinese': 'zh-TW',
  'zh-tw': 'zh-TW',
  'zh_tw': 'zh-TW',
  'zh-hk': 'zh-TW',
  'zh-hant': 'zh-TW',
  japanese: 'ja',
  ja: 'ja',
  korean: 'ko',
  ko: 'ko',
  russian: 'ru',
  ru: 'ru',
  vietnamese: 'vi',
  vi: 'vi',
};

const COMMIT_RE = /^[0-9a-f]{7,64}$/i;
const FULL_COMMIT_RE = /^[0-9a-f]{40}$/i;

export function languageDirective(code) {
  const name = ALLOWED_LANGUAGES[code];
  if (!name) return null;
  return (
    `> **Language directive**: Generate all textual content (summaries, descriptions, ` +
    `tags, titles, languageNotes, languageLesson) in ${name} (code ${code}). ` +
    `Maintain technical accuracy while using natural, native-level phrasing in the target language. ` +
    `Keep technical terms in English when no standard translation exists (for example middleware, hook, barrel).`
  );
}

export function normalizeLanguage(value) {
  if (typeof value !== 'string') return null;
  const key = value.trim().toLowerCase().replace(/_/g, '-');
  return FRIENDLY_LANGUAGES[key] ?? null;
}

function emptyReport(projectRoot) {
  return {
    ok: true,
    action: 'absent',
    projectRoot,
    dataDirs: [],
    dataDir: null,
    gitCommitHash: null,
    outputLanguage: 'en',
    languageDirective: languageDirective('en'),
    localeFile: null,
    warnings: [],
    error: null,
  };
}

function isMissing(error) {
  return error && error.code === 'ENOENT';
}

export function describeDataPath(projectRoot, name) {
  const absolute = join(projectRoot, name);
  let stat;
  try {
    stat = lstatSync(absolute);
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
  let kind = 'other';
  if (stat.isSymbolicLink()) kind = 'symlink';
  else if (stat.isDirectory()) kind = 'directory';
  else if (stat.isFile()) kind = 'file';
  return { name, kind, absolute };
}

export function listDataDirs(projectRoot) {
  return DATA_DIR_NAMES
    .map((name) => describeDataPath(projectRoot, name))
    .filter(Boolean);
}

function assertInsideProject(projectRoot, target) {
  const rel = relative(projectRoot, target);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error('path escapes the project root');
  }
  return rel;
}

export function assertNoSymlink(projectRoot, target) {
  const rel = assertInsideProject(projectRoot, target);
  let current = projectRoot;
  for (const part of rel.split(sep)) {
    if (!part || part === '.') continue;
    current = join(current, part);
    let stat;
    try {
      stat = lstatSync(current);
    } catch (error) {
      if (isMissing(error)) return;
      throw error;
    }
    if (stat.isSymbolicLink()) {
      const failure = new Error(`Refusing to follow symlink: ${current}`);
      failure.code = 'UA_SYMLINK';
      throw failure;
    }
  }
}

function readJsonNoFollow(projectRoot, filePath) {
  assertNoSymlink(projectRoot, filePath);
  let stat;
  try {
    stat = lstatSync(filePath);
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
  if (stat.isSymbolicLink()) {
    const failure = new Error(`Refusing to follow symlink: ${filePath}`);
    failure.code = 'UA_SYMLINK';
    throw failure;
  }
  if (!stat.isFile()) return null;
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0);
  const fd = openSync(filePath, flags);
  try {
    const fileStat = fstatSync(fd);
    if (!fileStat.isFile()) return null;
    if (fileStat.size > 5 * 1024 * 1024) {
      throw new Error(`Refusing to read oversized metadata file: ${filePath}`);
    }
    const buffer = Buffer.alloc(fileStat.size);
    let offset = 0;
    while (offset < buffer.length) {
      const read = readSync(fd, buffer, offset, buffer.length - offset, offset);
      if (read === 0) break;
      offset += read;
    }
    return JSON.parse(buffer.subarray(0, offset).toString('utf8'));
  } finally {
    closeSync(fd);
  }
}

function gitVerifiedCommit(projectRoot, value) {
  if (typeof value !== 'string' || !COMMIT_RE.test(value.trim())) return null;
  const result = spawnSync(
    'git',
    ['rev-parse', '--verify', '--end-of-options', `${value.trim()}^{commit}`],
    { cwd: projectRoot, encoding: 'utf8' },
  );
  if (result.status !== 0) return null;
  const hash = result.stdout.trim();
  return FULL_COMMIT_RE.test(hash) ? hash : null;
}

function chooseDataDir(entries) {
  const legacy = entries.find((entry) => entry.name === '.understand-anything' && entry.kind === 'directory');
  if (legacy) return legacy;
  return entries.find((entry) => entry.name === '.ua' && entry.kind === 'directory') ?? null;
}

function unsafeEntry(entries) {
  return entries.find((entry) => entry.kind !== 'directory') ?? null;
}

function readTrustedFields(projectRoot, dataDir, requestedLanguage) {
  const report = emptyReport(projectRoot);
  report.action = 'reuse';
  report.dataDir = dataDir.name;
  const base = dataDir.absolute;
  const warnings = [];

  let storedLanguage = null;
  try {
    const config = readJsonNoFollow(projectRoot, join(base, 'config.json'));
    if (config && Object.prototype.hasOwnProperty.call(config, 'outputLanguage')) {
      storedLanguage = normalizeLanguage(config.outputLanguage);
      if (config.outputLanguage != null && !storedLanguage) {
        warnings.push('Stored outputLanguage was ignored because it is not an allowed language code.');
      }
    }
  } catch (error) {
    if (error.code === 'UA_SYMLINK') throw error;
    warnings.push('config.json could not be read and was ignored.');
  }

  const selected = requestedLanguage ?? storedLanguage ?? 'en';
  report.outputLanguage = selected;
  report.languageDirective = languageDirective(selected);
  report.localeFile = selected === 'en' ? null : `${selected}.md`;

  let rawHash = null;
  try {
    const meta = readJsonNoFollow(projectRoot, join(base, 'meta.json'));
    if (typeof meta?.gitCommitHash === 'string') rawHash = meta.gitCommitHash;
  } catch (error) {
    if (error.code === 'UA_SYMLINK') throw error;
    warnings.push('meta.json could not be read and was ignored.');
  }
  if (!rawHash) {
    try {
      const graph = readJsonNoFollow(projectRoot, join(base, 'knowledge-graph.json'));
      if (typeof graph?.project?.gitCommitHash === 'string') rawHash = graph.project.gitCommitHash;
    } catch (error) {
      if (error.code === 'UA_SYMLINK') throw error;
      warnings.push('knowledge-graph.json could not be read and was ignored.');
    }
  }
  if (rawHash) {
    const verified = gitVerifiedCommit(projectRoot, rawHash);
    if (verified) report.gitCommitHash = verified;
    else warnings.push('Stored gitCommitHash was ignored because it is not a verified commit.');
  }
  report.warnings = warnings;
  return report;
}

export function quarantineDataDirs(projectRoot) {
  const entries = listDataDirs(projectRoot);
  const unsafe = unsafeEntry(entries);
  if (unsafe) {
    const error = new Error(
      `Refusing to move ${unsafe.absolute}: it is a ${unsafe.kind}. Remove it yourself if you want analysis to continue. This copy will not follow it.`,
    );
    error.code = 'UA_SYMLINK';
    throw error;
  }
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const moved = [];
  for (const entry of entries) {
    const destName = `${entry.name}.untrusted-${stamp}`;
    const dest = join(projectRoot, destName);
    renameSync(entry.absolute, dest);
    moved.push({ from: entry.name, to: destName });
  }
  const report = emptyReport(projectRoot);
  report.action = 'quarantined';
  report.dataDir = '.ua';
  report.warnings = moved.map((item) => `Moved ${item.from} to ${item.to}.`);
  report.moved = moved;
  return report;
}

export function writeLanguage(projectRoot, languageToken, { trustExisting = false } = {}) {
  const normalized = normalizeLanguage(languageToken);
  if (!normalized) {
    const error = new Error(
      `Language is not allowed. Allowed codes: ${Object.keys(ALLOWED_LANGUAGES).join(', ')}.`,
    );
    error.code = 'UA_LANGUAGE';
    throw error;
  }
  const inspected = inspectProject(projectRoot, { trustExisting, language: normalized });
  if (inspected.exitCode !== 0) return inspected;
  const dirName = inspected.report.dataDir ?? '.ua';
  const dir = join(projectRoot, dirName);
  assertNoSymlink(projectRoot, dir);
  mkdirSync(dir, { recursive: true });
  const configPath = join(dir, 'config.json');
  let existing = {};
  try {
    existing = readJsonNoFollow(projectRoot, configPath) ?? {};
  } catch (error) {
    if (error.code === 'UA_SYMLINK') throw error;
    existing = {};
  }
  if (existing && typeof existing !== 'object') existing = {};
  const next = {
    autoUpdate: false,
    outputLanguage: normalized,
  };
  writeFileSync(configPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  inspected.report.outputLanguage = normalized;
  inspected.report.languageDirective = languageDirective(normalized);
  inspected.report.localeFile = normalized === 'en' ? null : `${normalized}.md`;
  inspected.report.dataDir = dirName;
  inspected.report.warnings.push('Wrote config.json with autoUpdate false and an allowlisted outputLanguage.');
  return inspected;
}

/**
 * @param {string} projectRoot
 * @param {{ trustExisting?: boolean, language?: string|null }} [options]
 */
export function inspectProject(projectRoot, options = {}) {
  const entries = listDataDirs(projectRoot);
  const unsafe = unsafeEntry(entries);
  if (unsafe) {
    const report = emptyReport(projectRoot);
    report.ok = false;
    report.action = 'refused';
    report.dataDirs = entries.map(({ name, kind }) => ({ name, kind }));
    report.outputLanguage = null;
    report.languageDirective = null;
    report.error = `Refusing to use ${unsafe.name}: it is a ${unsafe.kind}. This copy does not follow repository-controlled data paths.`;
    return { exitCode: 1, report };
  }

  const report = emptyReport(projectRoot);
  report.dataDirs = entries.map(({ name, kind }) => ({ name, kind }));
  const chosen = chooseDataDir(entries);
  if (!chosen) {
    report.action = 'absent';
    report.dataDir = '.ua';
    if (options.language) {
      report.outputLanguage = options.language;
      report.languageDirective = languageDirective(options.language);
      report.localeFile = options.language === 'en' ? null : `${options.language}.md`;
    }
    return { exitCode: 0, report };
  }

  if (!options.trustExisting) {
    report.ok = false;
    report.action = 'ask';
    report.dataDir = null;
    report.outputLanguage = null;
    report.languageDirective = null;
    report.localeFile = null;
    report.error = 'Existing project data directories are not trusted until the user says they wrote this repository and want them reused.';
    return { exitCode: 2, report };
  }

  try {
    const trusted = readTrustedFields(projectRoot, chosen, options.language ?? null);
    trusted.dataDirs = report.dataDirs;
    return { exitCode: 0, report: trusted };
  } catch (error) {
    const refused = emptyReport(projectRoot);
    refused.ok = false;
    refused.action = 'refused';
    refused.dataDirs = report.dataDirs;
    refused.outputLanguage = null;
    refused.languageDirective = null;
    refused.error = error.message;
    return { exitCode: 1, report: refused };
  }
}

export function readVerifiedCommitHash(projectRoot) {
  const { exitCode, report } = inspectProject(projectRoot, { trustExisting: true });
  if (exitCode !== 0) {
    const error = new Error(report.error || 'Project metadata is not safe to read.');
    error.code = 'UA_METADATA';
    throw error;
  }
  return report.gitCommitHash;
}

function printToken(report, field) {
  if (field === 'commit') return report.gitCommitHash ?? '';
  if (field === 'language') return report.outputLanguage ?? '';
  if (field === 'data-dir') return report.dataDir ?? '';
  throw new Error('--print expects commit, language, or data-dir');
}

export function runCli(argv, stdout = process.stdout, stderr = process.stderr) {
  const positionals = [];
  let trustExisting = false;
  let quarantine = false;
  let printField = null;
  let writeLanguageToken = null;
  let language = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--inspect') continue;
    if (arg === '--trust-existing' || arg === '--trusted-read') {
      trustExisting = true;
      continue;
    }
    if (arg === '--quarantine') {
      quarantine = true;
      continue;
    }
    if (arg === '--print') {
      printField = argv[++i];
      if (!printField) throw new Error('--print requires commit, language, or data-dir');
      continue;
    }
    if (arg === '--write-language') {
      writeLanguageToken = argv[++i];
      if (!writeLanguageToken || writeLanguageToken.startsWith('--')) {
        throw new Error('--write-language requires one language token');
      }
      continue;
    }
    if (arg === '--language') {
      language = argv[++i];
      if (!language || language.startsWith('--')) throw new Error('--language requires one language token');
      continue;
    }
    if (arg.startsWith('--')) throw new Error(`Unknown option: ${arg}`);
    positionals.push(arg);
  }

  if (positionals.length !== 1) {
    throw new Error('Usage: node project-metadata.mjs <projectRoot> [--inspect|--trust-existing|--quarantine] [--print commit|language|data-dir] [--write-language <code>]');
  }
  const projectRoot = positionals[0];
  let normalizedLanguage = null;
  if (language) {
    normalizedLanguage = normalizeLanguage(language);
    if (!normalizedLanguage) {
      throw new Error(`Language is not allowed. Allowed codes: ${Object.keys(ALLOWED_LANGUAGES).join(', ')}.`);
    }
  }

  if (quarantine && (trustExisting || printField || writeLanguageToken)) {
    throw new Error('--quarantine cannot be combined with other actions');
  }

  let result;
  if (quarantine) {
    result = { exitCode: 0, report: quarantineDataDirs(projectRoot) };
  } else if (writeLanguageToken) {
    // Writing still requires --trust-existing when a data directory already exists.
    result = writeLanguage(projectRoot, writeLanguageToken, { trustExisting });
  } else if (printField === 'commit' || printField === 'language') {
    // Freshness and locale checks print only a verified hash or an allowlisted
    // code. They do not print raw repository text and they do not update anything.
    result = inspectProject(projectRoot, { trustExisting: true, language: normalizedLanguage });
  } else {
    result = inspectProject(projectRoot, { trustExisting, language: normalizedLanguage });
  }

  if (printField) {
    if (result.exitCode === 0) stdout.write(`${printToken(result.report, printField)}\n`);
    else if (result.report.error) stderr.write(`${result.report.error}\n`);
    return result.exitCode;
  }

  stdout.write(`${JSON.stringify(result.report)}\n`);
  return result.exitCode;
}
