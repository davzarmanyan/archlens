import { promises as fs, type Dirent } from 'node:fs';
import * as path from 'node:path';

/**
 * Thin, dependency-free file-system helpers used across the scanner and parser.
 * Every path returned is absolute and normalised with POSIX separators where a
 * relative form is requested, so downstream graph keys stay stable across OSes.
 */

/** Convert any path to POSIX separators (stable across Windows/Linux/macOS). */
export function toPosix(input: string): string {
  return input.split(path.sep).join('/');
}

/** Compute a workspace-relative, POSIX-normalised path. */
export function relativePosix(fromRoot: string, target: string): string {
  return toPosix(path.relative(fromRoot, target));
}

/** Return true when a file or directory exists and is readable. */
export async function pathExists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

/** Return true when the given path exists and is a directory. */
export async function isDirectory(target: string): Promise<boolean> {
  try {
    const stats = await fs.stat(target);
    return stats.isDirectory();
  } catch {
    return false;
  }
}

/** Read a UTF-8 text file, returning `undefined` if it does not exist. */
export async function readTextFile(target: string): Promise<string | undefined> {
  try {
    return await fs.readFile(target, 'utf8');
  } catch {
    return undefined;
  }
}

/**
 * Read and parse a JSON file. Returns `undefined` when the file is missing or
 * cannot be parsed, so callers can treat malformed config as "not present".
 */
export async function readJsonFile<T>(target: string): Promise<T | undefined> {
  const raw = await readTextFile(target);
  if (raw === undefined) {
    return undefined;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

/** Directory names that should never be descended into during discovery. */
const DEFAULT_PRUNED_DIRS = new Set<string>([
  'node_modules',
  '.git',
  '.nx',
  '.cache',
  'dist',
  'build',
  'out',
  'out-tsc',
  'coverage',
  'tmp',
  '.turbo',
  '.angular',
  '.next',
]);

/**
 * Recursively collect the absolute paths of every file whose basename matches
 * one of `fileNames`, skipping heavy/generated directories.
 *
 * @param root       Directory to start from (absolute).
 * @param fileNames  Basenames to match, e.g. `['package.json', 'project.json']`.
 * @param extraPrune Additional directory basenames to skip.
 */
export async function findFilesByName(
  root: string,
  fileNames: readonly string[],
  extraPrune: readonly string[] = [],
): Promise<string[]> {
  const wanted = new Set(fileNames);
  const pruned = new Set([...DEFAULT_PRUNED_DIRS, ...extraPrune]);
  const results: string[] = [];

  async function walk(dir: string): Promise<void> {
    let entries: Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }

    const subDirs: string[] = [];
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!pruned.has(entry.name) && !entry.name.startsWith('.')) {
          subDirs.push(path.join(dir, entry.name));
        }
        continue;
      }
      if (wanted.has(entry.name)) {
        results.push(path.join(dir, entry.name));
      }
    }

    await Promise.all(subDirs.map(walk));
  }

  await walk(root);
  return results;
}
