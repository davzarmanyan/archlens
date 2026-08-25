import * as path from 'node:path';
import type { WorkspaceKind } from '../types';
import { pathExists, readJsonFile, readTextFile } from '../utils/file-system';

/**
 * Shape of the parts of a root `package.json` relevant to workspace detection.
 */
interface RootPackageJson {
  readonly name?: string;
  readonly packageManager?: string;
  readonly workspaces?: readonly string[] | { readonly packages?: readonly string[] };
}

/**
 * The outcome of inspecting a workspace root: which manager owns it and the raw
 * package globs (when the manager declares them explicitly).
 */
export interface WorkspaceDetection {
  readonly workspaceRoot: string;
  readonly kind: WorkspaceKind;
  /**
   * Glob patterns that point at member packages, sourced from the manager's
   * config. Empty when the manager relies purely on filesystem discovery
   * (e.g. Nx `project.json` files).
   */
  readonly packageGlobs: readonly string[];
}

/**
 * Detect which workspace manager owns the directory at `workspaceRoot`.
 *
 * Detection is ordered from most specific to least specific so that, for
 * example, an Nx workspace that also declares npm `workspaces` is reported as
 * `nx` rather than `npm-workspace`.
 */
export async function detectWorkspace(workspaceRoot: string): Promise<WorkspaceDetection> {
  const root = path.resolve(workspaceRoot);
  const rootPkg = await readJsonFile<RootPackageJson>(path.join(root, 'package.json'));
  const declaredGlobs = extractWorkspaceGlobs(rootPkg);

  if (await pathExists(path.join(root, 'nx.json'))) {
    return { workspaceRoot: root, kind: 'nx', packageGlobs: declaredGlobs };
  }

  if (await pathExists(path.join(root, 'turbo.json'))) {
    return { workspaceRoot: root, kind: 'turborepo', packageGlobs: declaredGlobs };
  }

  const pnpmGlobs = await readPnpmWorkspaceGlobs(root);
  if (pnpmGlobs !== undefined) {
    return { workspaceRoot: root, kind: 'pnpm-workspace', packageGlobs: pnpmGlobs };
  }

  if (await pathExists(path.join(root, 'lerna.json'))) {
    return { workspaceRoot: root, kind: 'lerna', packageGlobs: declaredGlobs };
  }

  if (declaredGlobs.length > 0) {
    const kind: WorkspaceKind = usesYarn(rootPkg) ? 'yarn-workspace' : 'npm-workspace';
    return { workspaceRoot: root, kind, packageGlobs: declaredGlobs };
  }

  if (rootPkg !== undefined) {
    return { workspaceRoot: root, kind: 'single-package', packageGlobs: [] };
  }

  return { workspaceRoot: root, kind: 'unknown', packageGlobs: [] };
}

function extractWorkspaceGlobs(pkg: RootPackageJson | undefined): readonly string[] {
  const workspaces = pkg?.workspaces;
  if (workspaces === undefined) {
    return [];
  }
  if (Array.isArray(workspaces)) {
    return workspaces;
  }
  if (typeof workspaces === 'object' && 'packages' in workspaces) {
    return workspaces.packages ?? [];
  }
  return [];
}

function usesYarn(pkg: RootPackageJson | undefined): boolean {
  return typeof pkg?.packageManager === 'string' && pkg.packageManager.startsWith('yarn');
}

/**
 * Read `pnpm-workspace.yaml` `packages:` entries without pulling in a YAML
 * parser. The file has a flat, well-known shape, so a targeted line scan is
 * both sufficient and dependency-free. Returns `undefined` when the file is
 * absent (i.e. not a pnpm workspace).
 */
async function readPnpmWorkspaceGlobs(root: string): Promise<readonly string[] | undefined> {
  const raw = await readTextFile(path.join(root, 'pnpm-workspace.yaml'));
  if (raw === undefined) {
    return undefined;
  }

  const globs: string[] = [];
  let inPackages = false;
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) {
      continue;
    }
    if (/^packages:\s*$/.test(trimmed)) {
      inPackages = true;
      continue;
    }
    if (inPackages) {
      const match = /^-\s*(.+?)\s*$/.exec(trimmed);
      if (match) {
        globs.push(stripQuotes(match[1]));
        continue;
      }
      // A non-list, non-indented line ends the packages block.
      if (!line.startsWith(' ') && !line.startsWith('\t')) {
        inPackages = false;
      }
    }
  }
  return globs;
}

function stripQuotes(value: string): string {
  return value.replace(/^['"]/, '').replace(/['"]$/, '');
}
