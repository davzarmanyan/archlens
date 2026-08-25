import type {
  AnalysisReport,
  DependencyKind,
  DependencyRelation,
  ParsedImport,
  ScanOptions,
  ScanResult,
  WorkspaceProject,
} from '../types';
import { WorkspaceScanner } from '../scanner';
import { AstParser } from '../parser';
import { buildGraph } from '../graph';
import { readJsonFile } from '../utils/file-system';
import { Logger, logger as defaultLogger } from '../utils/logger';

const SCHEMA_VERSION = '1.0.0';
const TOOL_VERSION = '0.1.0';

/** `package.json` dependency buckets mapped to their {@link DependencyKind}. */
const MANIFEST_DEPENDENCY_FIELDS: ReadonlyArray<{
  readonly field: string;
  readonly kind: DependencyKind;
}> = [
  { field: 'dependencies', kind: 'runtime' },
  { field: 'devDependencies', kind: 'development' },
  { field: 'peerDependencies', kind: 'peer' },
  { field: 'optionalDependencies', kind: 'optional' },
];

type ManifestJson = Record<string, unknown>;

/**
 * The analysis orchestrator: ties the scanner, AST parser and graph builder
 * together into a single serialisable {@link AnalysisReport}. This is the one
 * place that knows the full pipeline; individual stages remain decoupled.
 */
export class AnalysisEngine {
  private readonly log: Logger;
  private readonly scanner: WorkspaceScanner;
  private readonly parser: AstParser;

  constructor(log: Logger = defaultLogger) {
    this.log = log;
    this.scanner = new WorkspaceScanner(log);
    this.parser = new AstParser(log);
  }

  async analyze(options: ScanOptions): Promise<AnalysisReport> {
    const scan = await this.scanner.scan(options);
    const parsed = await this.parser.parse(scan);

    const relations: DependencyRelation[] = [
      ...aggregateImportRelations(parsed.imports),
      ...(await this.manifestRelations(scan)),
    ];

    const graph = buildGraph(scan.projects, relations);

    this.log.info(
      `graph built: ${graph.nodes.length} node(s), ${graph.edges.length} edge(s), ` +
        `${graph.circularDependencies.length} cycle(s)`,
    );

    return {
      schemaVersion: SCHEMA_VERSION,
      toolVersion: TOOL_VERSION,
      generatedAt: new Date().toISOString(),
      workspaceRoot: scan.workspaceRoot,
      workspaceKind: scan.workspaceKind,
      projects: scan.projects,
      nodes: graph.nodes,
      edges: graph.edges,
      imports: parsed.imports,
      circularDependencies: graph.circularDependencies,
      metrics: graph.metrics,
    };
  }

  /** Cross-project edges declared explicitly in each project's package.json. */
  private async manifestRelations(scan: ScanResult): Promise<DependencyRelation[]> {
    const byPackageName = new Map<string, string>();
    for (const project of scan.projects) {
      byPackageName.set(project.name, project.id);
    }

    const relations: DependencyRelation[] = [];
    await Promise.all(
      scan.projects.map(async (project) => {
        const manifest = await this.readManifest(project);
        if (manifest === undefined) {
          return;
        }
        for (const { field, kind } of MANIFEST_DEPENDENCY_FIELDS) {
          const bucket = manifest[field];
          if (!isStringRecord(bucket)) {
            continue;
          }
          for (const dependencyName of Object.keys(bucket)) {
            const target = byPackageName.get(dependencyName);
            if (target !== undefined && target !== project.id) {
              relations.push({ source: project.id, target, kind, weight: 1 });
            }
          }
        }
      }),
    );

    return relations;
  }

  private async readManifest(
    project: WorkspaceProject,
  ): Promise<ManifestJson | undefined> {
    if (project.packageJsonPath === undefined) {
      return undefined;
    }
    return readJsonFile<ManifestJson>(project.packageJsonPath);
  }
}

/** Collapse per-file imports into one weighted relation per project pair. */
function aggregateImportRelations(
  imports: readonly ParsedImport[],
): DependencyRelation[] {
  const weightByPair = new Map<string, number>();
  for (const entry of imports) {
    const key = `${entry.fromProjectId}\u0000${entry.toProjectId}`;
    weightByPair.set(key, (weightByPair.get(key) ?? 0) + 1);
  }

  const relations: DependencyRelation[] = [];
  for (const [key, weight] of weightByPair) {
    const [source, target] = key.split('\u0000');
    relations.push({ source, target, kind: 'source-import', weight });
  }
  return relations;
}

function isStringRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
