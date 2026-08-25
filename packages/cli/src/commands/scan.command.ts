import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import type { ScanResult } from '../types';
import { WorkspaceScanner } from '../scanner';
import { Logger, LogLevel } from '../utils/logger';

/**
 * Options accepted by the `scan` command.
 */
export interface ScanCommandOptions {
  /** Directory to scan. Defaults to the current working directory. */
  readonly cwd: string;
  /** When set, write the JSON result to this file instead of stdout. */
  readonly output?: string;
  /** Include e2e projects in the output. */
  readonly includeE2e: boolean;
  /** Emit compact (non-indented) JSON. */
  readonly compact: boolean;
  /** Suppress all non-error logging. */
  readonly quiet: boolean;
  /** Enable verbose debug logging. */
  readonly verbose: boolean;
}

/**
 * `scan` — discover the workspace kind and its member projects, then emit a
 * JSON {@link ScanResult}. This is the first stage of the ArchLens pipeline; the
 * AST parser and graph builder consume this output in later steps.
 */
export async function runScanCommand(options: ScanCommandOptions): Promise<ScanResult> {
  const log = new Logger({
    scope: 'scan',
    level: resolveLogLevel(options),
  });

  const cwd = path.resolve(options.cwd);
  const scanner = new WorkspaceScanner(log);
  const result = await scanner.scan({
    cwd,
    includeE2e: options.includeE2e,
  });

  const json = JSON.stringify(result, null, options.compact ? undefined : 2);

  if (options.output) {
    const outputPath = path.resolve(options.output);
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    await fs.writeFile(outputPath, `${json}\n`, 'utf8');
    log.info(`report written to ${outputPath}`);
  } else {
    process.stdout.write(`${json}\n`);
  }

  return result;
}

function resolveLogLevel(options: ScanCommandOptions): LogLevel {
  if (options.quiet) {
    return LogLevel.Error;
  }
  if (options.verbose) {
    return LogLevel.Debug;
  }
  // When streaming JSON to stdout, keep human logs on stderr at warn level so
  // the stdout payload stays machine-parseable.
  return options.output ? LogLevel.Info : LogLevel.Warn;
}
