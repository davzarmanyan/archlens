import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import type { AnalysisReport } from '../types';
import { AnalysisEngine } from '../analyzer';
import { RefactorEngine } from '../ai';
import { Logger, LogLevel } from '../utils/logger';
import { checkCiLicense, CHECKOUT_URL } from '../auth';

export interface AnalyzeCommandOptions {
  readonly cwd: string;
  /** When set, write the JSON report to this file instead of stdout. */
  readonly output?: string;
  readonly includeE2e: boolean;
  readonly compact: boolean;
  /** Append AI/heuristic refactor suggestions for detected cycles. */
  readonly ai: boolean;
  /**
   * Pure-JSON output for CI. `true` → stdout, string → target file. Undefined
   * when the flag is absent.
   */
  readonly json?: string | boolean;
  /** Headless gate: set exit code 1 when cycles exceed {@link maxCycles}. */
  readonly ci: boolean;
  /** Maximum tolerated circular dependencies before failing in CI. */
  readonly maxCycles: number;
  readonly quiet: boolean;
  readonly verbose: boolean;
}

/**
 * `analyze` — run the full pipeline (scan → AST parse → graph build → cycle
 * detection) and emit the complete {@link AnalysisReport} as JSON. Supports
 * headless CI modes via `--json`/`--ci` that never require a UI and set a
 * non-zero exit code when the cycle budget is exceeded.
 */
export async function runAnalyzeCommand(
  options: AnalyzeCommandOptions,
): Promise<AnalysisReport> {
  const targetFile =
    options.output ?? (typeof options.json === 'string' ? options.json : undefined);
  const log = new Logger({
    scope: 'analyze',
    level: resolveLogLevel(options, targetFile),
  });

  const cwd = path.resolve(options.cwd);
  const engine = new AnalysisEngine(log);
  const report = await engine.analyze({ cwd, includeE2e: options.includeE2e });

  const payload: Record<string, unknown> = { ...report };
  if (options.ai) {
    const refactorEngine = new RefactorEngine(report, undefined, log);
    payload.aiProvider = refactorEngine.config.provider;
    payload.aiSuggestions = await refactorEngine.suggestAll();
  }

  const json = JSON.stringify(payload, null, options.compact ? undefined : 2);

  if (targetFile) {
    const outputPath = path.resolve(targetFile);
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    await fs.writeFile(outputPath, `${json}\n`, 'utf8');
    log.info(`report written to ${outputPath}`);
  } else if (!options.ci) {
    process.stdout.write(`${json}\n`);
  }

  if (options.ci) {
    const license = await checkCiLicense();
    if (!license.valid) {
      process.stderr.write(
        `archlens: INFO  — ${license.hasKey ? license.message : `No ARCHLENS_API_KEY set. To run ArchLens automatically in CI/CD, get your Team API Key at ${CHECKOUT_URL}`}\n`,
      );
    }
    gate(report.metrics.circularDependencyCount, options.maxCycles);
  }

  return report;
}

/** Emit a one-line CI verdict and set the process exit code accordingly. */
function gate(cycleCount: number, maxCycles: number): void {
  if (cycleCount > maxCycles) {
    process.stderr.write(
      `archlens: FAIL — ${cycleCount} circular dependency(ies) exceed threshold ${maxCycles}\n`,
    );
    process.exitCode = 1;
  } else {
    process.stderr.write(
      `archlens: PASS — ${cycleCount} circular dependency(ies) within threshold ${maxCycles}\n`,
    );
  }
}

function resolveLogLevel(
  options: AnalyzeCommandOptions,
  targetFile: string | undefined,
): LogLevel {
  if (options.quiet || options.ci) {
    return LogLevel.Error;
  }
  if (options.verbose) {
    return LogLevel.Debug;
  }
  return targetFile ? LogLevel.Info : LogLevel.Warn;
}
