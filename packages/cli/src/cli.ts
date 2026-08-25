import { Command } from 'commander';
import { runScanCommand } from './commands/scan.command';
import { runAnalyzeCommand } from './commands/analyze.command';
import { runFixCommand } from './commands/fix.command';
import { runServeCommand } from './commands/serve.command';

const TOOL_VERSION = '0.1.0';

/**
 * Build the ArchLens command-line program. Kept as a factory so it can be unit
 * tested (parse arbitrary argv) without touching `process.argv`.
 */
export function buildProgram(): Command {
  const program = new Command();

  program
    .name('archlens')
    .description(
      'Enterprise Monorepo & Micro-Frontend Architecture Analytics Engine',
    )
    .version(TOOL_VERSION, '-V, --version', 'output the ArchLens version');

  program
    .command('scan')
    .description('Detect the workspace type and discover all member projects')
    .option('-c, --cwd <path>', 'workspace root to scan', process.cwd())
    .option('-o, --output <file>', 'write the JSON report to a file instead of stdout')
    .option('--include-e2e', 'include e2e projects in the result', false)
    .option('--compact', 'emit compact (non-indented) JSON', false)
    .option('-q, --quiet', 'suppress non-error logging', false)
    .option('-v, --verbose', 'enable verbose debug logging', false)
    .action(async (opts: ScanCliOptions) => {
      await runScanCommand({
        cwd: opts.cwd,
        output: opts.output,
        includeE2e: opts.includeE2e,
        compact: opts.compact,
        quiet: opts.quiet,
        verbose: opts.verbose,
      });
    });

  program
    .command('analyze')
    .description('Run the full analysis pipeline and emit the JSON report')
    .option('-c, --cwd <path>', 'workspace root to analyze', process.cwd())
    .option('-o, --output <file>', 'write the JSON report to a file instead of stdout')
    .option('--json [file]', 'pure JSON output for CI (optionally to a file)')
    .option('--ci', 'headless gate: exit 1 if cycles exceed --max-cycles', false)
    .option('--max-cycles <n>', 'max tolerated circular dependencies in CI', '0')
    .option('--include-e2e', 'include e2e projects in the result', false)
    .option('--compact', 'emit compact (non-indented) JSON', false)
    .option('--ai', 'append AI/heuristic refactor suggestions for cycles', false)
    .option('-q, --quiet', 'suppress non-error logging', false)
    .option('-v, --verbose', 'enable verbose debug logging', false)
    .action(async (opts: AnalyzeCliOptions) => {
      await runAnalyzeCommand({
        cwd: opts.cwd,
        output: opts.output,
        json: opts.json,
        ci: opts.ci,
        maxCycles: Number.parseInt(opts.maxCycles, 10) || 0,
        includeE2e: opts.includeE2e,
        compact: opts.compact,
        ai: opts.ai,
        quiet: opts.quiet,
        verbose: opts.verbose,
      });
    });

  program
    .command('fix')
    .description('Generate AI/heuristic refactor suggestions for detected cycles')
    .option('-c, --cwd <path>', 'workspace root to analyze', process.cwd())
    .option('-o, --output <file>', 'write the suggestions to a file instead of stdout')
    .option('--include-e2e', 'include e2e projects in the result', false)
    .option('--json', 'emit JSON instead of Markdown', false)
    .option('-q, --quiet', 'suppress non-error logging', false)
    .option('-v, --verbose', 'enable verbose debug logging', false)
    .action(async (opts: FixCliOptions) => {
      await runFixCommand({
        cwd: opts.cwd,
        output: opts.output,
        includeE2e: opts.includeE2e,
        json: opts.json,
        quiet: opts.quiet,
        verbose: opts.verbose,
      });
    });

  program
    .command('serve')
    .description('Analyze the workspace and serve an interactive HTML dashboard')
    .option('-c, --cwd <path>', 'workspace root to analyze', process.cwd())
    .option('-H, --host <host>', 'host to bind', '127.0.0.1')
    .option('-p, --port <number>', 'port to bind (0 = ephemeral free port)', '0')
    .option('--include-e2e', 'include e2e projects in the result', false)
    .option('--no-open', 'do not open the dashboard in a browser')
    .option('-q, --quiet', 'suppress non-error logging', false)
    .option('-v, --verbose', 'enable verbose debug logging', false)
    .action(async (opts: ServeCliOptions) => {
      await runServeCommand({
        cwd: opts.cwd,
        host: opts.host,
        port: Number.parseInt(opts.port, 10) || 0,
        includeE2e: opts.includeE2e,
        open: opts.open,
        quiet: opts.quiet,
        verbose: opts.verbose,
      });
    });

  return program;
}

/** Raw option shape produced by Commander for the `scan` command. */
interface ScanCliOptions {
  readonly cwd: string;
  readonly output?: string;
  readonly includeE2e: boolean;
  readonly compact: boolean;
  readonly quiet: boolean;
  readonly verbose: boolean;
}

/** Raw option shape produced by Commander for the `analyze` command. */
interface AnalyzeCliOptions {
  readonly cwd: string;
  readonly output?: string;
  readonly json?: string | boolean;
  readonly ci: boolean;
  readonly maxCycles: string;
  readonly includeE2e: boolean;
  readonly compact: boolean;
  readonly ai: boolean;
  readonly quiet: boolean;
  readonly verbose: boolean;
}

/** Raw option shape produced by Commander for the `fix` command. */
interface FixCliOptions {
  readonly cwd: string;
  readonly output?: string;
  readonly includeE2e: boolean;
  readonly json: boolean;
  readonly quiet: boolean;
  readonly verbose: boolean;
}

/** Raw option shape produced by Commander for the `serve` command. */
interface ServeCliOptions {
  readonly cwd: string;
  readonly host: string;
  readonly port: string;
  readonly includeE2e: boolean;
  /** Commander maps `--no-open` to `open: false`. */
  readonly open: boolean;
  readonly quiet: boolean;
  readonly verbose: boolean;
}
