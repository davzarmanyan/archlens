#!/usr/bin/env node
import { buildProgram } from './cli';

export * from './types';
export * from './scanner';
export * from './parser';
export * from './graph';
export * from './analyzer';
export * from './ai';
export * from './server';
export { buildProgram } from './cli';

async function main(): Promise<void> {
  const program = buildProgram();
  await program.parseAsync(process.argv);
}

// Only auto-run when executed as a binary, not when imported as a library.
if (require.main === module) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`error: ${message}\n`);
    process.exitCode = 1;
  });
}
