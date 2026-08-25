/**
 * ArchLens core domain types.
 *
 * These interfaces are the shared contract between the scanner, the AST parser,
 * the graph engine and the reporter. They are intentionally serialisable (plain
 * data, no class instances) so an {@link AnalysisReport} can be emitted as JSON
 * or streamed to the SaaS backend without transformation.
 */

/**
 * The package/monorepo manager that produced the workspace layout.
 */
export type WorkspaceKind =
  | 'nx'
  | 'turborepo'
  | 'pnpm-workspace'
  | 'yarn-workspace'
  | 'npm-workspace'
  | 'lerna'
  | 'single-package'
  | 'unknown';

/**
 * The role a project plays inside the workspace.
 */
export type ProjectType = 'application' | 'library' | 'e2e' | 'unknown';

/**
 * Language ecosystem a project belongs to. Kept open-ended for future scanners.
 */
export type ProjectLanguage = 'typescript' | 'javascript' | 'mixed' | 'unknown';

/**
 * The reason a dependency edge exists between two projects.
 */
export type DependencyKind =
  /** Runtime dependency declared in `package.json` `dependencies`. */
  | 'runtime'
  /** Dev/test-only dependency declared in `package.json` `devDependencies`. */
  | 'development'
  /** Peer dependency declared in `package.json` `peerDependencies`. */
  | 'peer'
  /** Optional dependency declared in `package.json` `optionalDependencies`. */
  | 'optional'
  /** Import discovered by static AST analysis of source files. */
  | 'source-import'
  /** Nx implicit dependency (`implicitDependencies` or project graph). */
  | 'implicit';

/**
 * A single project (app or library) discovered in the workspace.
 */
export interface WorkspaceProject {
  /** Stable unique identifier used as the graph node key (usually the name). */
  readonly id: string;
  /** Human-readable project name (from `package.json` or `project.json`). */
  readonly name: string;
  /** Absolute path to the project root directory. */
  readonly root: string;
  /** Project root relative to the workspace root (POSIX separators). */
  readonly rootRelative: string;
  /** Whether the project is an application, library, etc. */
  readonly type: ProjectType;
  /** Dominant language of the project's source files. */
  readonly language: ProjectLanguage;
  /** Version from `package.json`, if the project is a publishable package. */
  readonly version?: string;
  /** Absolute path to the project's `package.json`, when present. */
  readonly packageJsonPath?: string;
  /** Absolute path to the project's `project.json` (Nx), when present. */
  readonly projectJsonPath?: string;
  /** Tags (e.g. Nx `tags`) used for boundary/lint enforcement. */
  readonly tags: readonly string[];
  /** Source file entry points / globs declared for the project, if any. */
  readonly sourceRoot?: string;
}

/**
 * A node in the dependency graph. Wraps a {@link WorkspaceProject} with the
 * metrics computed by the graph engine.
 */
export interface DependencyNode {
  /** Graph node key; equals {@link WorkspaceProject.id}. */
  readonly id: string;
  /** The underlying project this node represents. */
  readonly project: WorkspaceProject;
  /** Number of projects that depend on this node (incoming edges). */
  readonly inDegree: number;
  /** Number of projects this node depends on (outgoing edges). */
  readonly outDegree: number;
  /**
   * Instability metric (Robert C. Martin): `outDegree / (inDegree + outDegree)`.
   * Ranges from 0 (maximally stable) to 1 (maximally unstable).
   */
  readonly instability: number;
  /**
   * Impact weight: how many projects are (transitively) affected when this node
   * changes. Higher means a change here ripples further through the workspace.
   */
  readonly impact: number;
  /**
   * Identifier of the strongly-connected component this node belongs to.
   * Nodes sharing a component id with more than one member are part of a cycle.
   */
  readonly componentId: number;
}

/**
 * A directed edge between two projects in the dependency graph.
 */
export interface GraphEdge {
  /** Deterministic edge key, e.g. `"${source}->${target}"`. */
  readonly id: string;
  /** Source project id (the dependent). */
  readonly source: string;
  /** Target project id (the dependency). */
  readonly target: string;
  /** Why this edge exists. */
  readonly kind: DependencyKind;
  /**
   * Number of distinct references (imports/declarations) backing this edge.
   * Multiple source imports between the same pair collapse into one edge with a
   * higher weight.
   */
  readonly weight: number;
  /** True when this edge participates in at least one dependency cycle. */
  readonly circular: boolean;
}

/**
 * A detected circular dependency (a strongly-connected component of size > 1).
 */
export interface CircularDependency {
  /** Strongly-connected component id from the graph engine. */
  readonly componentId: number;
  /** Ordered project ids forming the cycle. */
  readonly cycle: readonly string[];
  /** Edges that close the cycle. */
  readonly edges: readonly GraphEdge[];
  /** Severity derived from cycle length and aggregate edge weight. */
  readonly severity: 'low' | 'medium' | 'high' | 'critical';
}

/**
 * Aggregate, workspace-level metrics.
 */
export interface WorkspaceMetrics {
  readonly projectCount: number;
  readonly edgeCount: number;
  readonly applicationCount: number;
  readonly libraryCount: number;
  readonly circularDependencyCount: number;
  /** Longest dependency path length (number of hops) in the graph. */
  readonly maxDependencyDepth: number;
  /** Average out-degree across all nodes. */
  readonly averageFanOut: number;
}

/**
 * The full, serialisable result of an ArchLens analysis run.
 */
export interface AnalysisReport {
  /** Report schema version, bumped on breaking shape changes. */
  readonly schemaVersion: string;
  /** ArchLens tool version that produced the report. */
  readonly toolVersion: string;
  /** ISO-8601 timestamp of when the analysis completed. */
  readonly generatedAt: string;
  /** Absolute path of the analysed workspace root. */
  readonly workspaceRoot: string;
  /** Detected workspace manager. */
  readonly workspaceKind: WorkspaceKind;
  /** All discovered projects. */
  readonly projects: readonly WorkspaceProject[];
  /** Graph nodes with computed metrics. */
  readonly nodes: readonly DependencyNode[];
  /** Graph edges. */
  readonly edges: readonly GraphEdge[];
  /** All cross-project imports discovered by the AST parser. */
  readonly imports: readonly ParsedImport[];
  /** All detected circular dependencies. */
  readonly circularDependencies: readonly CircularDependency[];
  /** Workspace-level aggregate metrics. */
  readonly metrics: WorkspaceMetrics;
}

/**
 * Options accepted by the scanner when discovering a workspace.
 */
export interface ScanOptions {
  /** Absolute or relative path to the workspace root to scan. */
  readonly cwd: string;
  /** Glob patterns to exclude from project discovery. */
  readonly ignore?: readonly string[];
  /** When true, include `e2e` projects in the result. */
  readonly includeE2e?: boolean;
}

/**
 * The result of the workspace-detection + discovery phase, consumed by the
 * AST parser and graph builder in later stages.
 */
export interface ScanResult {
  /** Absolute, normalised workspace root path. */
  readonly workspaceRoot: string;
  /** Detected workspace manager. */
  readonly workspaceKind: WorkspaceKind;
  /** All discovered projects, de-duplicated by {@link WorkspaceProject.id}. */
  readonly projects: readonly WorkspaceProject[];
}

/**
 * How an import statement was written in source.
 */
export type ImportKind =
  /** `import x from '...'` / `import '...'`. */
  | 'static'
  /** `import('...')` dynamic import expression. */
  | 'dynamic'
  /** `export ... from '...'` re-export. */
  | 're-export'
  /** CommonJS `require('...')`. */
  | 'require';

/**
 * A single cross-project import discovered by the AST parser. Same-project
 * imports are discarded upstream, so `fromProjectId !== toProjectId` always
 * holds.
 */
export interface ParsedImport {
  /** Project the importing file belongs to. */
  readonly fromProjectId: string;
  /** Project the import resolves to. */
  readonly toProjectId: string;
  /** The raw module specifier text, e.g. `@archlens/core`. */
  readonly specifier: string;
  /** How the import was written. */
  readonly importKind: ImportKind;
  /** True for `import type` / `export type` (type-only) references. */
  readonly typeOnly: boolean;
  /** Workspace-relative (POSIX) path of the file containing the import. */
  readonly sourceFile: string;
  /** Exact source text of the import statement (used to build code diffs). */
  readonly statementText: string;
}

/**
 * The output of the AST parsing phase.
 */
export interface ParseResult {
  /** All cross-project imports found across the workspace. */
  readonly imports: readonly ParsedImport[];
  /** Number of source files parsed. */
  readonly scannedFileCount: number;
}

/**
 * A raw, pre-aggregation dependency relationship fed into the graph builder.
 * Multiple relations between the same pair are collapsed into a single
 * {@link GraphEdge} whose weight is the sum of contributions.
 */
export interface DependencyRelation {
  readonly source: string;
  readonly target: string;
  readonly kind: DependencyKind;
  /** Contribution to the resulting edge weight (defaults to 1 per relation). */
  readonly weight: number;
}

/**
 * The computed graph, produced by the graph builder from a set of projects and
 * {@link DependencyRelation}s. A projection of {@link AnalysisReport}.
 */
export interface GraphAnalysis {
  readonly nodes: readonly DependencyNode[];
  readonly edges: readonly GraphEdge[];
  readonly circularDependencies: readonly CircularDependency[];
  readonly metrics: WorkspaceMetrics;
}

/**
 * The LLM/heuristic backend that produced a {@link RefactorSuggestion}.
 */
export type AiProvider = 'openai' | 'anthropic' | 'local' | 'heuristic';

/** A single, ordered remediation step in a refactoring plan. */
export interface RefactorStep {
  readonly title: string;
  readonly detail: string;
}

/** A before/after code change for one file, ready for diff rendering. */
export interface CodeDiff {
  /** Workspace-relative file path the change applies to. */
  readonly file: string;
  /** Language hint for syntax highlighting (e.g. `typescript`). */
  readonly language: string;
  readonly before: string;
  readonly after: string;
}

/**
 * An actionable proposal for breaking one circular dependency.
 */
export interface RefactorSuggestion {
  readonly componentId: number;
  readonly cycle: readonly string[];
  readonly severity: CircularDependency['severity'];
  /** Which backend generated this suggestion. */
  readonly provider: AiProvider;
  /** Why the cycle exists. */
  readonly rootCause: string;
  /** The recommended edge/seam to cut, in prose. */
  readonly breakingPoint: string;
  /** Ordered remediation steps. */
  readonly steps: readonly RefactorStep[];
  /** Concrete import-statement diffs implementing the fix. */
  readonly diffs: readonly CodeDiff[];
  /** One-line executive summary. */
  readonly summary: string;
}

/**
 * Resolved AI provider configuration. API keys are read from the environment
 * and never serialised into any report or response.
 */
export interface AiConfig {
  readonly provider: AiProvider;
  readonly apiKey?: string;
  readonly model: string;
  readonly baseUrl?: string;
  readonly timeoutMs: number;
}
