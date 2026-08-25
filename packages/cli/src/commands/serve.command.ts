import { spawn } from 'node:child_process';
import * as path from 'node:path';
import type { RunningServer } from '../server';
import { startReportServer } from '../server';
import { AnalysisEngine } from '../analyzer';
import { Logger, LogLevel } from '../utils/logger';

export interface ServeCommandOptions {
  readonly cwd: string;
  readonly host: string;
  /** Preferred port; `0` picks a free ephemeral port. */
  readonly port: number;
  readonly includeE2e: boolean;
  /** Open the dashboard in the default browser once the server is ready. */
  readonly open: boolean;
  readonly quiet: boolean;
  readonly verbose: boolean;
}

/**
 * `serve` — scan the workspace and expose the result as an interactive HTML
 * dashboard over an ephemeral local HTTP server, optionally opening a browser.
 * The returned {@link RunningServer} lets callers/tests shut it down.
 */
export async function runServeCommand(
  options: ServeCommandOptions,
): Promise<RunningServer> {
  const log = new Logger({
    scope: 'serve',
    level: options.quiet ? LogLevel.Error : options.verbose ? LogLevel.Debug : LogLevel.Info,
  });

  const cwd = path.resolve(options.cwd);
  const engine = new AnalysisEngine(log);
  const report = await engine.analyze({ cwd, includeE2e: options.includeE2e });

  const server = await startReportServer(report, {
    host: options.host,
    port: options.port,
    logger: log,
  });

  log.info(`open ${server.url} in your browser (Ctrl+C to stop)`);

  if (options.open) {
    openInBrowser(server.url, log);
  }

  registerShutdown(server, log);
  return server;
}

/** Launch the OS default browser at `url`, best-effort and non-fatal. */
function openInBrowser(url: string, log: Logger): void {
  const platform = process.platform;
  let command: string;
  let args: readonly string[];

  if (platform === 'win32') {
    command = 'cmd';
    args = ['/c', 'start', '', url];
  } else if (platform === 'darwin') {
    command = 'open';
    args = [url];
  } else {
    command = 'xdg-open';
    args = [url];
  }

  try {
    const child = spawn(command, args, { stdio: 'ignore', detached: true });
    child.on('error', (err) => log.warn(`could not open browser: ${err.message}`));
    child.unref();
  } catch (err) {
    log.warn(`could not open browser: ${(err as Error).message}`);
  }
}

/** Close the server cleanly on SIGINT/SIGTERM so the port is released. */
function registerShutdown(server: RunningServer, log: Logger): void {
  const shutdown = (signal: NodeJS.Signals): void => {
    log.info(`received ${signal}, shutting down`);
    void server.close().finally(() => process.exit(0));
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
