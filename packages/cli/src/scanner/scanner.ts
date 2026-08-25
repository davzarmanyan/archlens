import * as path from 'node:path';
import type { Dirent } from 'node:fs';
import type {
  ProjectLanguage,
  ProjectType,
  ScanOptions,
  ScanResult,
  WorkspaceProject,
} from '../types';
import {
  findFilesByName,
  isDirectory,
  readJsonFile,
  relativePosix,
} from '../utils/file-system';
import { Logger, logger as defaultLogger } from '../utils/logger';
import { detectWorkspace, WorkspaceDetection } from './workspace-detector';

/** Relevant fields of a member `package.json`. */
interface MemberPackageJson {
  readonly name?: string;
  readonly version?: string;
  readonly private?: boolean;
  readonly bin?: string | Record<string, string>;
  readonly workspaces?: unknown;
}

/** Relevant fields of an Nx `project.json`. */
interface NxProjectJson {
  readonly name?: string;
  readonly projectType?: string;
  readonly sourceRoot?: string;
  readonly tags?: readonly string[];
}

/**
 * The workspace scanner: turns a directory on disk into a normalised list of
 * {@link WorkspaceProject}s. It is deliberately free of any AST/graph concerns —
 * later stages consume its {@link ScanResult}.
 */
export class WorkspaceScanner {
  private readonly log: Logger;

  constructor(log: Logger = defaultLogger) {
    this.log = log;
  }

  /**
   * Discover the workspace kind and all member projects.
   */
  async scan(options: ScanOptions): Promise<ScanResult> {
    const detection = await detectWorkspace(options.cwd);
    this.log.debug('detected workspace', {
      root: detection.workspaceRoot,
      kind: detection.kind,
    });

    const manifests = await this.collectManifests(detection.workspaceRoot);
    const projects = await this.buildProjects(detection, manifests, options);

    this.log.info(
      `discovered ${projects.length} project(s) in a ${detection.kind} workspace`,
    );

    return {
      workspaceRoot: detection.workspaceRoot,
      workspaceKind: detection.kind,
      projects,
    };
  }

  /**
   * Locate every `package.json` and `project.json` under the workspace root,
   * grouped by the directory that contains them.
   */
  private async collectManifests(root: string): Promise<Map<string, ManifestPaths>> {
    const files = await findFilesByName(root, ['package.json', 'project.json']);
    const byDir = new Map<string, ManifestPaths>();

    for (const file of files) {
      const dir = path.dirname(file);
      const base = path.basename(file);
      const entry = byDir.get(dir) ?? {};
      if (base === 'package.json') {
        entry.packageJsonPath = file;
      } else {
        entry.projectJsonPath = file;
      }
      byDir.set(dir, entry);
    }

    // The root package.json describes the workspace itself, not a member
    // project, unless it is the only manifest (a single-package repo).
    if (byDir.size > 1) {
      const rootEntry = byDir.get(root);
      if (rootEntry && rootEntry.projectJsonPath === undefined) {
        byDir.delete(root);
      }
    }

    return byDir;
  }

  private async buildProjects(
    detection: WorkspaceDetection,
    manifests: Map<string, ManifestPaths>,
    options: ScanOptions,
  ): Promise<WorkspaceProject[]> {
    const projects: WorkspaceProject[] = [];
    const seenIds = new Set<string>();

    for (const [dir, paths] of manifests) {
      const project = await this.buildProject(detection, dir, paths);
      if (project === undefined) {
        continue;
      }
      if (!options.includeE2e && project.type === 'e2e') {
        continue;
      }
      if (seenIds.has(project.id)) {
        this.log.warn(`duplicate project id "${project.id}" ignored`, {
          root: project.rootRelative,
        });
        continue;
      }
      seenIds.add(project.id);
      projects.push(project);
    }

    return projects.sort((a, b) => a.id.localeCompare(b.id));
  }

  private async buildProject(
    detection: WorkspaceDetection,
    dir: string,
    paths: ManifestPaths,
  ): Promise<WorkspaceProject | undefined> {
    const pkg = paths.packageJsonPath
      ? await readJsonFile<MemberPackageJson>(paths.packageJsonPath)
      : undefined;
    const nx = paths.projectJsonPath
      ? await readJsonFile<NxProjectJson>(paths.projectJsonPath)
      : undefined;

    const name = nx?.name ?? pkg?.name ?? path.basename(dir);
    if (name.length === 0) {
      return undefined;
    }

    const rootRelative = relativePosix(detection.workspaceRoot, dir) || '.';
    // Nx `sourceRoot` is workspace-relative; normalise it to project-relative so
    // it composes correctly with the project root everywhere else.
    const sourceRoot = nx?.sourceRoot
      ? relativePosix(dir, path.resolve(detection.workspaceRoot, nx.sourceRoot))
      : await this.resolveSourceRoot(dir);

    return {
      id: name,
      name,
      root: dir,
      rootRelative,
      type: resolveProjectType(nx, pkg, rootRelative),
      language: await resolveLanguage(dir, sourceRoot),
      version: pkg?.version,
      packageJsonPath: paths.packageJsonPath,
      projectJsonPath: paths.projectJsonPath,
      tags: nx?.tags ?? [],
      sourceRoot,
    };
  }

  /** Best-effort detection of a conventional `src` source root. */
  private async resolveSourceRoot(dir: string): Promise<string | undefined> {
    const candidate = path.join(dir, 'src');
    return (await isDirectory(candidate)) ? 'src' : undefined;
  }
}

interface ManifestPaths {
  packageJsonPath?: string;
  projectJsonPath?: string;
}

function resolveProjectType(
  nx: NxProjectJson | undefined,
  pkg: MemberPackageJson | undefined,
  rootRelative: string,
): ProjectType {
  if (nx?.projectType === 'application') {
    return 'application';
  }
  if (nx?.projectType === 'library') {
    return 'library';
  }
  if (/(^|\/)(e2e|.*-e2e)($|\/)/.test(rootRelative)) {
    return 'e2e';
  }
  if (pkg?.bin !== undefined) {
    return 'application';
  }
  if (pkg?.name !== undefined && pkg.private !== true) {
    return 'library';
  }
  return 'unknown';
}

async function resolveLanguage(
  dir: string,
  sourceRoot: string | undefined,
): Promise<ProjectLanguage> {
  const searchDir = sourceRoot ? path.join(dir, sourceRoot) : dir;
  const exts = await collectExtensions(searchDir);
  const hasTs = exts.has('.ts') || exts.has('.tsx');
  const hasJs = exts.has('.js') || exts.has('.jsx') || exts.has('.mjs') || exts.has('.cjs');

  if (hasTs && hasJs) {
    return 'mixed';
  }
  if (hasTs) {
    return 'typescript';
  }
  if (hasJs) {
    return 'javascript';
  }
  return 'unknown';
}

/** Collect the set of source-file extensions present under a directory. */
async function collectExtensions(dir: string): Promise<Set<string>> {
  const { promises: fs } = await import('node:fs');
  const pruned = new Set(['node_modules', 'dist', 'build', '.git', 'coverage']);
  const exts = new Set<string>();

  async function walk(current: string, depth: number): Promise<void> {
    if (depth > 6) {
      return;
    }
    let entries: Dirent[];
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    const subDirs: string[] = [];
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!pruned.has(entry.name) && !entry.name.startsWith('.')) {
          subDirs.push(path.join(current, entry.name));
        }
        continue;
      }
      const ext = path.extname(entry.name).toLowerCase();
      if (ext.length > 0) {
        exts.add(ext);
      }
    }
    await Promise.all(subDirs.map((sub) => walk(sub, depth + 1)));
  }

  await walk(dir, 0);
  return exts;
}
