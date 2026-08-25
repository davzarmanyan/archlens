import { build } from 'esbuild';

// Packages resolved at runtime from node_modules (loaded via require.resolve),
// so they stay external rather than inlined into the bundle.
const RUNTIME_EXTERNAL = ['cytoscape', 'dagre', 'cytoscape-dagre'];

const common = {
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  logLevel: 'info',
  legalComments: 'none',
};

async function main() {
  await build({
    ...common,
    entryPoints: ['packages/cli/src/index.ts'],
    outfile: 'packages/cli/dist/main.js',
    external: RUNTIME_EXTERNAL,
  });

  // Also write to root dist/ for the GitHub Action runtime
  await build({
    ...common,
    entryPoints: ['packages/cli/src/index.ts'],
    outfile: 'dist/packages/cli/main.js',
    external: RUNTIME_EXTERNAL,
  });

  // The CI commenter is fully self-contained (@actions/* bundled in) so it runs
  // without any node_modules present in the action's environment.
  await build({
    ...common,
    entryPoints: ['packages/cli/src/ci/github-commenter.ts'],
    outfile: 'dist/ci/github-commenter.js',
  });

  process.stdout.write(
    'Bundled: packages/cli/dist/main.js, dist/packages/cli/main.js and dist/ci/github-commenter.js\n',
  );
}

main().catch((error) => {
  process.stderr.write(`bundle failed: ${error?.message ?? error}\n`);
  process.exit(1);
});
