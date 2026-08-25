/**
 * Minimal, dependency-free structured logger. Keeps CLI output consistent and
 * lets us silence everything (e.g. when the report is piped to another process)
 * via {@link LogLevel.Silent}.
 */

export enum LogLevel {
  Silent = 0,
  Error = 1,
  Warn = 2,
  Info = 3,
  Debug = 4,
}

const LEVEL_LABEL: Record<Exclude<LogLevel, LogLevel.Silent>, string> = {
  [LogLevel.Error]: 'error',
  [LogLevel.Warn]: 'warn',
  [LogLevel.Info]: 'info',
  [LogLevel.Debug]: 'debug',
};

export interface LoggerOptions {
  readonly level?: LogLevel;
  /** Prefix prepended to every message, e.g. the command name. */
  readonly scope?: string;
}

export class Logger {
  private level: LogLevel;
  private readonly scope: string;

  constructor(options: LoggerOptions = {}) {
    this.level = options.level ?? LogLevel.Info;
    this.scope = options.scope ? `[${options.scope}] ` : '';
  }

  setLevel(level: LogLevel): void {
    this.level = level;
  }

  error(message: string, ...args: readonly unknown[]): void {
    this.write(LogLevel.Error, message, args, process.stderr);
  }

  warn(message: string, ...args: readonly unknown[]): void {
    this.write(LogLevel.Warn, message, args, process.stderr);
  }

  info(message: string, ...args: readonly unknown[]): void {
    this.write(LogLevel.Info, message, args, process.stdout);
  }

  debug(message: string, ...args: readonly unknown[]): void {
    this.write(LogLevel.Debug, message, args, process.stdout);
  }

  private write(
    level: Exclude<LogLevel, LogLevel.Silent>,
    message: string,
    args: readonly unknown[],
    stream: NodeJS.WriteStream,
  ): void {
    if (this.level < level) {
      return;
    }
    const label = LEVEL_LABEL[level];
    const suffix = args.length > 0 ? ` ${args.map(stringify).join(' ')}` : '';
    stream.write(`${this.scope}${label}: ${message}${suffix}\n`);
  }
}

function stringify(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/** Default shared logger instance. */
export const logger = new Logger();
