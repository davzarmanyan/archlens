import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import type { RefactorSuggestion } from '../types';
import { AnalysisEngine } from '../analyzer';
import { RefactorEngine } from '../ai';
import { Logger, LogLevel } from '../utils/logger';

export interface FixCommandOptions {
  readonly cwd: string;
  readonly includeE2e: boolean;
  /** Emit machine-readable JSON instead of Markdown. */
  readonly json: boolean;
  /** Write output to a file instead of stdout. */
  readonly output?: string;
  readonly quiet: boolean;
  readonly verbose: boolean;
}

/**
 * `fix` — run the full analysis, then emit AI (or heuristic) refactoring
 * proposals for every detected circular dependency as Markdown (default) or
 * JSON. Designed for headless CI runs; exits cleanly with no cycles.
 */
export async function runFixCommand(
  options: FixCommandOptions,
): Promise<readonly RefactorSuggestion[]> {
  const log = new Logger({
    scope: 'fix',
    level: options.quiet ? LogLevel.Error : options.verbose ? LogLevel.Debug : LogLevel.Info,
  });

  const cwd = path.resolve(options.cwd);
  const report = await new AnalysisEngine(log).analyze({ cwd, includeE2e: options.includeE2e });
  const engine = new RefactorEngine(report, undefined, log);
  const suggestions = await engine.suggestAll();

  const rendered = options.json
    ? JSON.stringify({ provider: engine.config.provider, suggestions }, null, 2)
    : renderMarkdown(suggestions, engine.config.provider, report.workspaceKind);

  if (options.output) {
    const outputPath = path.resolve(options.output);
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    await fs.writeFile(outputPath, `${rendered}\n`, 'utf8');
    log.info(`refactor report written to ${outputPath}`);
  } else {
    process.stdout.write(`${rendered}\n`);
  }

  return suggestions;
}

function renderMarkdown(
  suggestions: readonly RefactorSuggestion[],
  provider: string,
  workspaceKind: string,
): string {
  const lines: string[] = [];
  lines.push('# ArchLens — AI Refactor Suggestions');
  lines.push('');
  lines.push(`- Workspace: \`${workspaceKind}\``);
  lines.push(`- Provider: \`${provider}\``);
  lines.push(`- Cycles analysed: **${suggestions.length}**`);
  lines.push('');

  if (suggestions.length === 0) {
    lines.push('No circular dependencies detected. Architecture is acyclic. ✅');
    return lines.join('\n');
  }

  suggestions.forEach((s, index) => {
    const chain = `${s.cycle.join(' → ')} → ${s.cycle[0] ?? ''}`;
    lines.push(`## ${index + 1}. Cycle #${s.componentId} — ${s.severity.toUpperCase()}`);
    lines.push('');
    lines.push(`\`${chain}\``);
    lines.push('');
    lines.push('### Root cause');
    lines.push(s.rootCause);
    lines.push('');
    lines.push('### Breaking point');
    lines.push(s.breakingPoint);
    lines.push('');
    lines.push('### Proposed structural fix');
    s.steps.forEach((step, i) => {
      lines.push(`${i + 1}. **${step.title}** — ${step.detail}`);
    });
    lines.push('');
    if (s.diffs.length > 0) {
      lines.push('### Code diff preview');
      for (const diff of s.diffs) {
        lines.push(`**${diff.file}**`);
        lines.push('```diff');
        for (const line of diff.before.split('\n')) {
          lines.push(`- ${line}`);
        }
        for (const line of diff.after.split('\n')) {
          lines.push(`+ ${line}`);
        }
        lines.push('```');
      }
      lines.push('');
    }
    lines.push(`> ${s.summary}`);
    lines.push('');
  });

  return lines.join('\n').trimEnd();
}
