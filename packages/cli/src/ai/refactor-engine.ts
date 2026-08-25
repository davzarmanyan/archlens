import type {
  AiConfig,
  AiProvider,
  AnalysisReport,
  CircularDependency,
  CodeDiff,
  GraphEdge,
  ParsedImport,
  RefactorStep,
  RefactorSuggestion,
} from '../types';
import { Logger, logger as defaultLogger } from '../utils/logger';

/**
 * Resolve the active AI provider from the environment. API keys are read here
 * and kept only in memory; they are never serialised into a report or logged.
 *
 * Precedence: explicit `ARCHLENS_AI_PROVIDER` → OpenAI key → Anthropic key →
 * local OpenAI-compatible endpoint → deterministic heuristic.
 */
export function resolveAiConfig(env: NodeJS.ProcessEnv = process.env): AiConfig {
  const timeoutMs = Number.parseInt(env.ARCHLENS_AI_TIMEOUT_MS ?? '', 10) || 30_000;
  const explicit = env.ARCHLENS_AI_PROVIDER?.toLowerCase() as AiProvider | undefined;

  const openAiKey = env.OPENAI_API_KEY;
  const anthropicKey = env.ANTHROPIC_API_KEY;
  const localBaseUrl = env.ARCHLENS_AI_BASE_URL;
  const localKey = env.ARCHLENS_AI_API_KEY;

  const provider: AiProvider =
    explicit ??
    (openAiKey ? 'openai' : anthropicKey ? 'anthropic' : localBaseUrl ? 'local' : 'heuristic');

  switch (provider) {
    case 'openai':
      return {
        provider,
        apiKey: openAiKey,
        model: env.ARCHLENS_AI_MODEL ?? 'gpt-4o-mini',
        baseUrl: env.ARCHLENS_AI_BASE_URL ?? 'https://api.openai.com/v1',
        timeoutMs,
      };
    case 'anthropic':
      return {
        provider,
        apiKey: anthropicKey,
        model: env.ARCHLENS_AI_MODEL ?? 'claude-3-5-sonnet-latest',
        baseUrl: env.ARCHLENS_AI_BASE_URL ?? 'https://api.anthropic.com/v1',
        timeoutMs,
      };
    case 'local':
      return {
        provider,
        apiKey: localKey,
        model: env.ARCHLENS_AI_MODEL ?? 'local-model',
        baseUrl: localBaseUrl,
        timeoutMs,
      };
    default:
      return { provider: 'heuristic', model: 'deterministic-heuristic', timeoutMs };
  }
}

/**
 * Generates {@link RefactorSuggestion}s for detected circular dependencies.
 *
 * When an LLM provider is configured it builds a structured prompt (including
 * the exact import statements forming the cycle) and asks for a JSON plan;
 * otherwise, and on any failure, it falls back to a deterministic heuristic so
 * the tool works fully offline and in CI without credentials.
 */
export class RefactorEngine {
  readonly config: AiConfig;
  private readonly report: AnalysisReport;
  private readonly log: Logger;

  constructor(report: AnalysisReport, config: AiConfig = resolveAiConfig(), log: Logger = defaultLogger) {
    this.report = report;
    this.config = config;
    this.log = log;
  }

  /** Suggestions for every detected cycle. */
  async suggestAll(): Promise<RefactorSuggestion[]> {
    const results: RefactorSuggestion[] = [];
    for (const cycle of this.report.circularDependencies) {
      results.push(await this.suggestForCycle(cycle));
    }
    return results;
  }

  /** Suggestion for the cycle with the given strongly-connected component id. */
  async suggestForComponent(componentId: number): Promise<RefactorSuggestion | undefined> {
    const cycle = this.report.circularDependencies.find((c) => c.componentId === componentId);
    return cycle ? this.suggestForCycle(cycle) : undefined;
  }

  /** Suggestion for a specific cycle. */
  async suggestForCycle(cycle: CircularDependency): Promise<RefactorSuggestion> {
    const involved = this.importsInCycle(cycle);

    if (this.config.provider === 'heuristic' || this.config.apiKey === undefined) {
      return this.heuristicSuggestion(cycle, involved);
    }

    try {
      return await this.llmSuggestion(cycle, involved);
    } catch (error) {
      this.log.warn(
        `AI provider "${this.config.provider}" failed, using heuristic fallback: ${(error as Error).message}`,
      );
      const fallback = this.heuristicSuggestion(cycle, involved);
      return {
        ...fallback,
        summary: `${fallback.summary} (AI provider unavailable — heuristic fallback used.)`,
      };
    }
  }

  private importsInCycle(cycle: CircularDependency): ParsedImport[] {
    const members = new Set(cycle.cycle);
    return this.report.imports.filter(
      (imp) => members.has(imp.fromProjectId) && members.has(imp.toProjectId),
    );
  }

  // --- Heuristic (deterministic) engine -----------------------------------

  private heuristicSuggestion(
    cycle: CircularDependency,
    involved: readonly ParsedImport[],
  ): RefactorSuggestion {
    const sharedLib = deriveSharedLibName(cycle.cycle);
    const breaking = pickBreakingEdge(cycle, involved);
    const chain = `${cycle.cycle.join(' → ')} → ${cycle.cycle[0] ?? ''}`;

    const source = breaking.edge.source;
    const target = breaking.edge.target;
    const allTypeOnly =
      breaking.imports.length > 0 && breaking.imports.every((imp) => imp.typeOnly);

    const rootCause =
      `Projects ${cycle.cycle.join(', ')} form a strongly-connected component: ` +
      `${chain}. The loop closes because "${source}" imports from "${target}" while ` +
      `"${target}" depends (directly or transitively) back on "${source}".` +
      (allTypeOnly
        ? ` Every import on the "${source} → ${target}" edge is type-only, which makes it a clean seam to cut.`
        : '');

    const breakingPoint =
      `Cut the "${source} → ${target}" edge by extracting the shared contracts it relies on ` +
      `into a new dependency-free library "${sharedLib}".`;

    const steps: RefactorStep[] = [
      {
        title: `Create the shared library "${sharedLib}"`,
        detail: `Scaffold a new leaf library (e.g. libs/${leafName(sharedLib)}) that has no dependency on any cycle member.`,
      },
      {
        title: 'Move the shared contracts',
        detail: `Move the interfaces/types/constants that "${source}" consumes from "${target}" into "${sharedLib}".`,
      },
      {
        title: 'Repoint the imports',
        detail:
          breaking.imports.length > 0
            ? `Update the ${breaking.imports.length} import(s) in "${source}" to import from "${sharedLib}" instead of "${target}".`
            : `Update "${source}" to consume "${sharedLib}" instead of declaring a dependency on "${target}".`,
      },
      {
        title: 'Verify the cycle is broken',
        detail: `"${source}" no longer references "${target}", cutting the ${chain} loop. Re-run \`archlens analyze\` to confirm zero cycles.`,
      },
    ];

    const diffs: CodeDiff[] = breaking.imports.map((imp) => ({
      file: imp.sourceFile,
      language: 'typescript',
      before: imp.statementText,
      after: replaceSpecifier(imp.statementText, imp.specifier, sharedLib),
    }));

    return {
      componentId: cycle.componentId,
      cycle: cycle.cycle,
      severity: cycle.severity,
      provider: 'heuristic',
      rootCause,
      breakingPoint,
      steps,
      diffs,
      summary: `Extract shared contracts into "${sharedLib}" to break a ${cycle.severity} cycle across ${cycle.cycle.length} projects.`,
    };
  }

  // --- LLM engine ----------------------------------------------------------

  private async llmSuggestion(
    cycle: CircularDependency,
    involved: readonly ParsedImport[],
  ): Promise<RefactorSuggestion> {
    const prompt = buildPrompt(cycle, involved, this.report);
    const raw = await this.callProvider(prompt.system, prompt.user);
    const parsed = parseModelJson(raw);

    const heuristic = this.heuristicSuggestion(cycle, involved);
    return {
      componentId: cycle.componentId,
      cycle: cycle.cycle,
      severity: cycle.severity,
      provider: this.config.provider,
      rootCause: str(parsed.rootCause) ?? heuristic.rootCause,
      breakingPoint: str(parsed.breakingPoint) ?? heuristic.breakingPoint,
      steps: coerceSteps(parsed.steps) ?? heuristic.steps,
      diffs: coerceDiffs(parsed.diffs) ?? heuristic.diffs,
      summary: str(parsed.summary) ?? heuristic.summary,
    };
  }

  private async callProvider(system: string, user: string): Promise<string> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);
    try {
      if (this.config.provider === 'anthropic') {
        return await this.callAnthropic(system, user, controller.signal);
      }
      return await this.callOpenAiCompatible(system, user, controller.signal);
    } finally {
      clearTimeout(timer);
    }
  }

  private async callOpenAiCompatible(
    system: string,
    user: string,
    signal: AbortSignal,
  ): Promise<string> {
    const response = await fetch(`${this.config.baseUrl}/chat/completions`, {
      method: 'POST',
      signal,
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${this.config.apiKey ?? ''}`,
      },
      body: JSON.stringify({
        model: this.config.model,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} from ${this.config.provider}`);
    }
    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error('empty completion');
    }
    return content;
  }

  private async callAnthropic(
    system: string,
    user: string,
    signal: AbortSignal,
  ): Promise<string> {
    const response = await fetch(`${this.config.baseUrl}/messages`, {
      method: 'POST',
      signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': this.config.apiKey ?? '',
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: this.config.model,
        max_tokens: 1500,
        temperature: 0.2,
        system,
        messages: [{ role: 'user', content: user }],
      }),
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} from anthropic`);
    }
    const data = (await response.json()) as { content?: Array<{ text?: string }> };
    const content = data.content?.map((block) => block.text ?? '').join('').trim();
    if (!content) {
      throw new Error('empty completion');
    }
    return content;
  }
}

// --- Prompt construction ---------------------------------------------------

function buildPrompt(
  cycle: CircularDependency,
  involved: readonly ParsedImport[],
  report: AnalysisReport,
): { system: string; user: string } {
  const system =
    'You are a principal software architect specialising in monorepo dependency ' +
    'hygiene. You break circular dependencies with minimal, safe, incremental ' +
    'refactors. Respond with STRICT JSON only, matching exactly this shape: ' +
    '{"rootCause": string, "breakingPoint": string, "steps": [{"title": string, ' +
    '"detail": string}], "diffs": [{"file": string, "language": string, "before": ' +
    'string, "after": string}], "summary": string}. Do not wrap the JSON in ' +
    'markdown fences.';

  const importLines = involved
    .map(
      (imp) =>
        `- ${imp.fromProjectId} → ${imp.toProjectId} [${imp.importKind}${imp.typeOnly ? ', type-only' : ''}] in ${imp.sourceFile}: ${imp.statementText}`,
    )
    .join('\n');

  const user =
    `Workspace kind: ${report.workspaceKind}.\n` +
    `Circular dependency (severity ${cycle.severity}): ${cycle.cycle.join(' → ')} → ${cycle.cycle[0] ?? ''}.\n\n` +
    `Exact cross-project import statements forming this cycle:\n${importLines || '(none captured — cycle inferred from package.json dependencies)'}\n\n` +
    'Identify the single best breaking point and produce a concrete, ordered ' +
    'refactoring plan. Prefer extracting shared interfaces/types into a new ' +
    'dependency-free library. For each affected import, provide a before/after ' +
    'diff using the real import statement text above.';

  return { system, user };
}

// --- Response coercion -----------------------------------------------------

interface LooseSuggestion {
  rootCause?: unknown;
  breakingPoint?: unknown;
  steps?: unknown;
  diffs?: unknown;
  summary?: unknown;
}

function parseModelJson(raw: string): LooseSuggestion {
  const trimmed = raw.trim().replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
  try {
    return JSON.parse(trimmed) as LooseSuggestion;
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1)) as LooseSuggestion;
    }
    throw new Error('model did not return valid JSON');
  }
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

function coerceSteps(value: unknown): RefactorStep[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const steps = value
    .map((item) => {
      const record = item as Record<string, unknown>;
      const title = str(record.title);
      const detail = str(record.detail);
      return title && detail ? { title, detail } : undefined;
    })
    .filter((s): s is RefactorStep => s !== undefined);
  return steps.length > 0 ? steps : undefined;
}

function coerceDiffs(value: unknown): CodeDiff[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const diffs = value
    .map((item) => {
      const record = item as Record<string, unknown>;
      const file = str(record.file);
      const before = str(record.before);
      const after = str(record.after);
      if (!file || before === undefined || after === undefined) {
        return undefined;
      }
      return { file, language: str(record.language) ?? 'typescript', before, after };
    })
    .filter((d): d is CodeDiff => d !== undefined);
  return diffs.length > 0 ? diffs : undefined;
}

// --- Heuristic helpers -----------------------------------------------------

interface BreakingEdge {
  readonly edge: GraphEdge;
  readonly imports: ParsedImport[];
}

/**
 * Choose the cycle edge that is cheapest to cut: prefer an edge whose imports
 * are entirely type-only, otherwise the lowest-weight edge.
 */
function pickBreakingEdge(
  cycle: CircularDependency,
  involved: readonly ParsedImport[],
): BreakingEdge {
  const candidates = cycle.edges.map((edge) => {
    const imports = involved.filter(
      (imp) => imp.fromProjectId === edge.source && imp.toProjectId === edge.target,
    );
    const allTypeOnly = imports.length > 0 && imports.every((imp) => imp.typeOnly);
    return { edge, imports, allTypeOnly };
  });

  candidates.sort((a, b) => {
    if (a.allTypeOnly !== b.allTypeOnly) {
      return a.allTypeOnly ? -1 : 1;
    }
    return a.edge.weight - b.edge.weight;
  });

  const best = candidates[0];
  if (best) {
    return { edge: best.edge, imports: best.imports };
  }
  // Degenerate guard: synthesise an edge from the cycle order.
  const source = cycle.cycle[0] ?? '';
  const target = cycle.cycle[1] ?? source;
  return {
    edge: { id: `${source}->${target}`, source, target, kind: 'source-import', weight: 1, circular: true },
    imports: [],
  };
}

/** Derive a shared-library name that matches the workspace's scope convention. */
function deriveSharedLibName(cycle: readonly string[]): string {
  for (const member of cycle) {
    if (member.startsWith('@') && member.includes('/')) {
      return `${member.slice(0, member.indexOf('/'))}/shared-types`;
    }
  }
  return 'shared-types';
}

function leafName(pkg: string): string {
  const slash = pkg.lastIndexOf('/');
  return slash >= 0 ? pkg.slice(slash + 1) : pkg;
}

function replaceSpecifier(statement: string, specifier: string, replacement: string): string {
  return statement.split(specifier).join(replacement);
}
