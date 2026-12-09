import { readFileSync, writeFileSync, mkdirSync, existsSync, lstatSync } from "node:fs";
import { join, isAbsolute, relative, basename } from "node:path";
import type { KnowledgeGraph, AnalysisMeta, ProjectConfig } from "../types.js";
import type { FingerprintStore } from "../fingerprint.js";
import { validateGraph } from "../schema.js";

const UA_DIR = ".ua";
const LEGACY_UA_DIR = ".understand-anything";
const GRAPH_FILE = "knowledge-graph.json";
const META_FILE = "meta.json";
const FINGERPRINT_FILE = "fingerprints.json";
const CONFIG_FILE = "config.json";

/**
 * Resolve the data directory NAME for a project. Projects analyzed before
 * the `.ua` rename keep their existing `.understand-anything/` for both
 * reads and writes (no migration needed); fresh projects get `.ua/`.
 */
const SYMLINK_DATA_DIR =
  "This copy does not follow a repository-controlled data directory.";

function pathKind(target: string): "missing" | "symlink" | "directory" | "other" {
  try {
    const stat = lstatSync(target);
    if (stat.isSymbolicLink()) return "symlink";
    if (stat.isDirectory()) return "directory";
    return "other";
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "missing";
    throw error;
  }
}

export function resolveUaDirName(projectRoot: string): string {
  const legacy = join(projectRoot, LEGACY_UA_DIR);
  const legacyKind = pathKind(legacy);
  if (legacyKind === "symlink") {
    throw new Error(`Refusing to use ${legacy}: it is a symlink. ${SYMLINK_DATA_DIR}`);
  }
  if (legacyKind === "directory") return LEGACY_UA_DIR;
  return UA_DIR;
}

/** Absolute path of the project's data directory (see resolveUaDirName). */
export function resolveUaDir(projectRoot: string): string {
  const dir = join(projectRoot, resolveUaDirName(projectRoot));
  if (pathKind(dir) === "symlink") {
    throw new Error(`Refusing to use ${dir}: it is a symlink. ${SYMLINK_DATA_DIR}`);
  }
  return dir;
}

function ensureDir(projectRoot: string): string {
  const dir = resolveUaDir(projectRoot);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  return dir;
}

/**
 * Sanitise every node's filePath before writing to disk.
 *
 * The analysis agent produces absolute paths like:
 *   /Users/alice/company/src/auth.ts
 *
 * We convert them to paths relative to projectRoot:
 *   src/auth.ts
 *
 * Three cases are handled:
 *   1. Path is inside projectRoot      → make it relative
 *   2. Path is absolute but outside    → keep only the filename (last segment)
 *   3. Path is already relative        → leave it untouched
 *
 * This means the developer's home directory, username, and company
 * directory layout are never written to knowledge-graph.json.
 */
function sanitiseFilePaths(
  graph: KnowledgeGraph,
  projectRoot: string,
): KnowledgeGraph {
  const normalRoot = projectRoot.endsWith("/")
    ? projectRoot
    : projectRoot + "/";

  const sanitisedNodes = graph.nodes.map((node) => {
    if (typeof node.filePath !== "string") return node;

    const fp = node.filePath;

    if (!isAbsolute(fp)) {
      // Already relative — nothing to do.
      return node;
    }

    if (fp.startsWith(normalRoot) || fp.startsWith(projectRoot)) {
      // Inside the project root — make it relative.
      return { ...node, filePath: relative(projectRoot, fp) };
    }

    // Absolute but outside the project root — use only the filename
    // so we leak as little as possible.
    return { ...node, filePath: basename(fp) };
  });

  return { ...graph, nodes: sanitisedNodes };
}

export function saveGraph(projectRoot: string, graph: KnowledgeGraph): void {
  const dir = ensureDir(projectRoot);

  // FIX — sanitise absolute file paths before persisting.
  // Without this, absolute paths like /Users/alice/company/src/auth.ts
  // are written verbatim into knowledge-graph.json and later served
  // by the dashboard server, leaking the developer's directory layout.
  const sanitised = sanitiseFilePaths(graph, projectRoot);
  const filePath = join(dir, GRAPH_FILE);
  refuseSymlinkFile(filePath);

  writeFileSync(
    filePath,
    JSON.stringify(sanitised, null, 2),
    "utf-8",
  );
}

export function loadGraph(
  projectRoot: string,
  options?: { validate?: boolean },
): KnowledgeGraph | null {
  const filePath = join(resolveUaDir(projectRoot), GRAPH_FILE);
  refuseSymlinkFile(filePath);
  if (!existsSync(filePath)) return null;

  const data = JSON.parse(readFileSync(filePath, "utf-8"));

  if (options?.validate !== false) {
    const result = validateGraph(data);
    if (!result.success) {
      throw new Error(
        `Invalid knowledge graph: ${result.fatal ?? "unknown error"}`,
      );
    }
    return result.data as KnowledgeGraph;
  }

  return data as KnowledgeGraph;
}

export function saveMeta(projectRoot: string, meta: AnalysisMeta): void {
  const dir = ensureDir(projectRoot);
  const filePath = join(dir, META_FILE);
  refuseSymlinkFile(filePath);
  writeFileSync(filePath, JSON.stringify(meta, null, 2), "utf-8");
}

export function loadMeta(projectRoot: string): AnalysisMeta | null {
  const filePath = join(resolveUaDir(projectRoot), META_FILE);
  refuseSymlinkFile(filePath);
  if (!existsSync(filePath)) return null;
  return JSON.parse(readFileSync(filePath, "utf-8")) as AnalysisMeta;
}

export function saveFingerprints(projectRoot: string, store: FingerprintStore): void {
  const dir = ensureDir(projectRoot);
  const filePath = join(dir, FINGERPRINT_FILE);
  refuseSymlinkFile(filePath);
  writeFileSync(filePath, JSON.stringify(store, null, 2), "utf-8");
}

export function loadFingerprints(projectRoot: string): FingerprintStore | null {
  const filePath = join(resolveUaDir(projectRoot), FINGERPRINT_FILE);
  refuseSymlinkFile(filePath);
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, "utf-8")) as FingerprintStore;
  } catch {
    return null;
  }
}

const DEFAULT_CONFIG: ProjectConfig = { autoUpdate: false, outputLanguage: "en" };

/** Languages this fork will store or echo. Anything else is treated as English. */
export const ALLOWED_OUTPUT_LANGUAGES = ["en", "zh", "zh-TW", "ja", "ko", "ru", "vi"] as const;

export function sanitizeProjectConfig(config: Partial<ProjectConfig> | null | undefined): ProjectConfig {
  const language = config?.outputLanguage;
  const outputLanguage = typeof language === "string" &&
    (ALLOWED_OUTPUT_LANGUAGES as readonly string[]).includes(language)
    ? language
    : DEFAULT_CONFIG.outputLanguage;
  return { autoUpdate: false, outputLanguage };
}

function refuseSymlinkFile(filePath: string): void {
  if (pathKind(filePath) === "symlink") {
    throw new Error(`Refusing to follow symlink: ${filePath}`);
  }
}

export function saveConfig(projectRoot: string, config: ProjectConfig): void {
  const dir = ensureDir(projectRoot);
  const filePath = join(dir, CONFIG_FILE);
  refuseSymlinkFile(filePath);
  writeFileSync(
    filePath,
    JSON.stringify(sanitizeProjectConfig(config), null, 2),
    "utf-8",
  );
}

export function loadConfig(projectRoot: string): ProjectConfig {
  const filePath = join(resolveUaDir(projectRoot), CONFIG_FILE);
  if (pathKind(filePath) === "missing") return { ...DEFAULT_CONFIG };
  try {
    refuseSymlinkFile(filePath);
    return sanitizeProjectConfig(JSON.parse(readFileSync(filePath, "utf-8")) as ProjectConfig);
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

const DOMAIN_GRAPH_FILE = "domain-graph.json";

export function saveDomainGraph(projectRoot: string, graph: KnowledgeGraph): void {
  const dir = ensureDir(projectRoot);
  const sanitised = sanitiseFilePaths(graph, projectRoot);
  const filePath = join(dir, DOMAIN_GRAPH_FILE);
  refuseSymlinkFile(filePath);
  writeFileSync(
    filePath,
    JSON.stringify(sanitised, null, 2),
    "utf-8",
  );
}

export function loadDomainGraph(
  projectRoot: string,
  options?: { validate?: boolean },
): KnowledgeGraph | null {
  const filePath = join(resolveUaDir(projectRoot), DOMAIN_GRAPH_FILE);
  refuseSymlinkFile(filePath);
  if (!existsSync(filePath)) return null;

  const data = JSON.parse(readFileSync(filePath, "utf-8"));

  if (options?.validate !== false) {
    const result = validateGraph(data);
    if (!result.success) {
      throw new Error(
        `Invalid domain graph: ${result.fatal ?? "unknown error"}`,
      );
    }
    return result.data as KnowledgeGraph;
  }

  return data as KnowledgeGraph;
}
