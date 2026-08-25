# ◈ ArchLens

[![Build](https://img.shields.io/github/actions/workflow/status/davzarmanyan/archlens/ci.yml?branch=main&label=build&style=flat-square)](https://github.com/davzarmanyan/archlens/actions)
[![npm version](https://img.shields.io/npm/v/@archlens/cli?style=flat-square&color=cb3837)](https://www.npmjs.com/package/@archlens/cli)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)
[![Node >=20](https://img.shields.io/badge/node-%3E%3D20-brightgreen?style=flat-square)](https://nodejs.org)

**Enterprise Monorepo & Micro-Frontend Architecture Analytics Engine.**  
Detect circular dependencies, visualize your dependency graph, and get AI-powered refactor suggestions — all in one CLI.

---

## Quick Start

```bash
npx @archlens/cli analyze
```

> Runs analysis in the current directory and prints a full JSON report. No install required.

---

## Installation

```bash
# Global install
npm install -g @archlens/cli

# Or use directly via npx
npx @archlens/cli analyze --cwd ./my-monorepo
```

---

## Commands

| Command | Description |
|---------|-------------|
| `archlens scan` | Detect workspace type and list all member projects |
| `archlens analyze` | Full dependency graph analysis + circular dependency report |
| `archlens fix` | AI/heuristic refactor suggestions for detected cycles |
| `archlens serve` | Interactive HTML dashboard served locally |

### Examples

```bash
# Analyze and write report to file
archlens analyze --cwd ./my-nx-workspace --output report.json

# Serve the interactive dashboard
archlens serve --cwd ./my-workspace

# CI gate — fail if any circular deps are found
archlens analyze --ci --max-cycles 0

# Get AI refactor suggestions as Markdown
archlens fix --cwd ./my-workspace

# Scan only (no analysis), compact JSON
archlens scan --compact
```

---

## Key Features

### Visual Dependency Graph
Interactive Cytoscape.js graph rendered in your browser. Filter by project, highlight cycles, and zoom into any part of your architecture.

### Tarjan Cycle Detection
O(V+E) Tarjan's SCC algorithm finds every circular dependency in your codebase — including transitive ones hidden across 5+ hops.

### AI Code-Fix Engine
Heuristic and LLM-powered suggestions to break cycles: extract shared interfaces, invert dependencies, or split projects — with exact file-level diffs.

### CI/CD GitHub Actions Integration
Drop-in GitHub Action that posts a dependency report as a PR comment and fails the build when cycle count exceeds a configurable threshold.

```yaml
- uses: davzarmanyan/archlens@main
  with:
    cwd: '.'
    max-cycles: '0'
    github-token: ${{ secrets.GITHUB_TOKEN }}
```

---

## Supported Workspace Types

| Workspace | Detection |
|-----------|-----------|
| Nx | `nx.json` |
| npm Workspaces | `package.json` `workspaces` field |
| Yarn Workspaces | `package.json` `workspaces` field |
| pnpm Workspaces | `pnpm-workspace.yaml` |
| Turborepo | `turbo.json` |
| Lerna | `lerna.json` |
| Rush | `rush.json` |

---

## Output Schema

```jsonc
{
  "schemaVersion": "1.0.0",
  "workspaceKind": "nx",
  "projects": [...],
  "nodes": [...],          // graph nodes with instability + impact metrics
  "edges": [...],          // dependency edges with circular flag
  "imports": [...],        // source-level import trace
  "circularDependencies": [...],
  "metrics": {
    "projectCount": 42,
    "circularDependencyCount": 3,
    "maxDependencyDepth": 7,
    "averageFanOut": 2.4
  }
}
```

---

## GitHub Action

See [`action.yml`](action.yml) for the full GitHub Action configuration. It runs `archlens analyze --ci` and posts a formatted PR comment with the full dependency report.

---

## License

MIT © ArchLens Contributors
