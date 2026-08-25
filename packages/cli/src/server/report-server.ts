import * as http from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { AnalysisReport, RefactorSuggestion } from '../types';
import { Logger } from '../utils/logger';
import { RefactorEngine } from '../ai';
import { renderDashboardHtml } from './dashboard';
import { verifyLicense, isValidKeyFormat } from '../auth';

/** Browser vendor bundles served from `node_modules` at `/vendor/*`. */
const VENDOR_ASSETS: ReadonlyArray<{ readonly route: string; readonly pkg: string; readonly rel: string }> = [
  { route: '/vendor/cytoscape.min.js', pkg: 'cytoscape', rel: 'dist/cytoscape.min.js' },
  { route: '/vendor/dagre.min.js', pkg: 'dagre', rel: 'dist/dagre.min.js' },
  { route: '/vendor/cytoscape-dagre.js', pkg: 'cytoscape-dagre', rel: 'dist/cytoscape-dagre.min.js' },
];

export interface ReportServerOptions {
  /** Preferred host to bind. Defaults to `127.0.0.1`. */
  readonly host?: string;
  /** Preferred port. `0` (default) asks the OS for an ephemeral free port. */
  readonly port?: number;
  readonly logger?: Logger;
}

/** A running report server handle. */
export interface RunningServer {
  readonly url: string;
  readonly port: number;
  readonly host: string;
  /** Gracefully stop the server. */
  close(): Promise<void>;
}

/**
 * A tiny, dependency-free HTTP server that serves the analysis report as an
 * HTML dashboard plus a JSON API. Uses only `node:http` so it adds no runtime
 * deps.
 *
 * Routes:
 *  - `GET /`                    → HTML dashboard
 *  - `GET /api/report`          → the full {@link AnalysisReport} JSON
 *  - `GET /api/graph`           → graph projection (nodes, edges, cycles, metrics)
 *  - `GET /vendor/*.js`         → cytoscape / dagre browser bundles
 *  - `GET /healthz`             → liveness probe
 */
export function startReportServer(
  report: AnalysisReport,
  options: ReportServerOptions = {},
): Promise<RunningServer> {
  const host = options.host ?? '127.0.0.1';
  const port = options.port ?? 0;
  const log = options.logger;

  const html = renderDashboardHtml(report);
  const reportJson = JSON.stringify(report);
  const graphJson = JSON.stringify({
    workspaceRoot: report.workspaceRoot,
    workspaceKind: report.workspaceKind,
    nodes: report.nodes,
    edges: report.edges,
    imports: report.imports,
    circularDependencies: report.circularDependencies,
    metrics: report.metrics,
  });
  const vendor = loadVendorAssets(log);
  const refactorEngine = new RefactorEngine(report, undefined, log);
  const suggestionCache = new Map<number, RefactorSuggestion>();

  const server = http.createServer((req, res) => {
    const url = req.url ?? '/';

    if (req.method === 'POST' && url === '/api/ai/refactor') {
      void handleRefactor(req, res, report, refactorEngine, suggestionCache, log);
      return;
    }

    if (req.method === 'POST' && url === '/api/verify-license') {
      void handleVerifyLicense(req, res, log);
      return;
    }

    if (req.method !== 'GET') {
      send(res, 405, 'text/plain; charset=utf-8', 'Method Not Allowed');
      return;
    }

    if (url === '/' || url.startsWith('/?')) {
      send(res, 200, 'text/html; charset=utf-8', html);
      return;
    }
    if (url === '/api/report') {
      send(res, 200, 'application/json; charset=utf-8', reportJson);
      return;
    }
    if (url === '/api/graph') {
      send(res, 200, 'application/json; charset=utf-8', graphJson);
      return;
    }
    if (url === '/api/ai/status') {
      send(
        res,
        200,
        'application/json; charset=utf-8',
        JSON.stringify({
          provider: refactorEngine.config.provider,
          model: refactorEngine.config.model,
          cycleCount: report.circularDependencies.length,
        }),
      );
      return;
    }
    const asset = vendor.get(url);
    if (asset !== undefined) {
      send(res, 200, 'application/javascript; charset=utf-8', asset);
      return;
    }
    if (url === '/healthz') {
      send(res, 200, 'application/json; charset=utf-8', '{"status":"ok"}');
      return;
    }
    send(res, 404, 'text/plain; charset=utf-8', 'Not Found');
  });

  return new Promise<RunningServer>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const address = server.address() as AddressInfo;
      const boundPort = address.port;
      const url = `http://${host}:${boundPort}/`;
      log?.info(`report server listening on ${url}`);

      resolve({
        url,
        port: boundPort,
        host,
        close: () =>
          new Promise<void>((res, rej) => {
            server.close((err) => (err ? rej(err) : res()));
          }),
      });
    });
  });
}

function send(
  res: http.ServerResponse,
  status: number,
  contentType: string,
  body: string,
): void {
  res.writeHead(status, {
    'content-type': contentType,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(body);
}

/**
 * Handle `POST /api/ai/refactor`. Body: `{ componentId: number }`. Resolves the
 * matching cycle, generates (or returns a cached) {@link RefactorSuggestion},
 * and responds with JSON. Generation may call an external LLM; failures degrade
 * to the heuristic engine inside {@link RefactorEngine}.
 */
async function handleRefactor(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  report: AnalysisReport,
  engine: RefactorEngine,
  cache: Map<number, RefactorSuggestion>,
  log: Logger | undefined,
): Promise<void> {
  try {
    const body = await readBody(req);
    const payload = body.length > 0 ? (JSON.parse(body) as { componentId?: number }) : {};
    const componentId =
      typeof payload.componentId === 'number'
        ? payload.componentId
        : report.circularDependencies[0]?.componentId;

    if (componentId === undefined) {
      send(res, 404, 'application/json; charset=utf-8', '{"error":"no cycles to refactor"}');
      return;
    }

    const cached = cache.get(componentId);
    if (cached !== undefined) {
      send(res, 200, 'application/json; charset=utf-8', JSON.stringify(cached));
      return;
    }

    const suggestion = await engine.suggestForComponent(componentId);
    if (suggestion === undefined) {
      send(res, 404, 'application/json; charset=utf-8', '{"error":"cycle not found"}');
      return;
    }

    cache.set(componentId, suggestion);
    send(res, 200, 'application/json; charset=utf-8', JSON.stringify(suggestion));
  } catch (error) {
    log?.warn(`refactor request failed: ${(error as Error).message}`);
    send(res, 500, 'application/json; charset=utf-8', '{"error":"refactor failed"}');
  }
}

/**
 * Handle `POST /api/verify-license`. Body: `{ "apiKey": "al_live_..." }`.
 * Validates format locally then delegates to the remote license server.
 * The raw key is never logged.
 *
 *  Routes:
 *  - `POST /api/verify-license`  → `{ valid, plan, message }`
 */
async function handleVerifyLicense(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  log: Logger | undefined,
): Promise<void> {
  try {
    const body = await readBody(req);
    const payload = body.length > 0 ? (JSON.parse(body) as { apiKey?: unknown }) : {};
    const apiKey = typeof payload.apiKey === 'string' ? payload.apiKey : '';

    if (!apiKey) {
      send(res, 400, 'application/json; charset=utf-8', JSON.stringify({ valid: false, plan: 'free', message: 'apiKey is required.' }));
      return;
    }

    if (!isValidKeyFormat(apiKey)) {
      send(res, 200, 'application/json; charset=utf-8', JSON.stringify({ valid: false, plan: 'free', message: 'Invalid API key format.' }));
      return;
    }

    const status = await verifyLicense(apiKey);
    send(res, 200, 'application/json; charset=utf-8', JSON.stringify(status));
  } catch (error) {
    log?.warn(`verify-license request failed: ${(error as Error).message}`);
    send(res, 500, 'application/json; charset=utf-8', '{"error":"license verification failed"}');
  }
}

/** Read a request body with a hard size cap to avoid unbounded buffering. */
function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > 1_000_000) {
        reject(new Error('request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/**
 * Read the browser vendor bundles from `node_modules` once at startup and map
 * them to their routes. Missing bundles are logged and skipped so the dashboard
 * can degrade gracefully rather than crash the server.
 */
function loadVendorAssets(log: Logger | undefined): Map<string, string> {
  const assets = new Map<string, string>();
  for (const { route, pkg, rel } of VENDOR_ASSETS) {
    const root = resolvePackageRoot(pkg);
    if (root === undefined) {
      log?.warn(`vendor asset unavailable: ${pkg} (package not resolved)`);
      continue;
    }
    const filePath = path.join(root, rel);
    try {
      assets.set(route, readFileSync(filePath, 'utf8'));
    } catch (error) {
      log?.warn(`vendor asset unavailable: ${filePath} (${(error as Error).message})`);
    }
  }
  return assets;
}

/**
 * Locate a package's root directory from its resolvable entry point. Avoids
 * `require.resolve('<pkg>/package.json')`, which fails for packages (e.g.
 * cytoscape) whose `exports` map does not expose `package.json`.
 */
function resolvePackageRoot(pkg: string): string | undefined {
  let entry: string;
  try {
    entry = require.resolve(pkg);
  } catch {
    return undefined;
  }
  const leaf = pkg.split('/').pop() ?? pkg;
  let dir = path.dirname(entry);
  for (let i = 0; i < 8; i += 1) {
    if (path.basename(dir) === leaf && existsSync(path.join(dir, 'package.json'))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  return undefined;
}
