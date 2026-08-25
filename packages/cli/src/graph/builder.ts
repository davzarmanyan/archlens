import Graph from 'graphology';
import type {
  CircularDependency,
  DependencyKind,
  DependencyNode,
  DependencyRelation,
  GraphAnalysis,
  GraphEdge,
  WorkspaceMetrics,
  WorkspaceProject,
} from '../types';
import { tarjanScc } from './tarjan';

interface NodeAttributes {
  readonly project: WorkspaceProject;
}

interface EdgeAttributes {
  kind: DependencyKind;
  weight: number;
}

/** Precedence used when multiple relation kinds connect the same pair. */
const KIND_PRECEDENCE: Record<DependencyKind, number> = {
  'source-import': 6,
  runtime: 5,
  peer: 4,
  optional: 3,
  development: 2,
  implicit: 1,
};

/**
 * The graph builder: turns a set of projects and raw {@link DependencyRelation}s
 * into a fully-computed {@link GraphAnalysis} (nodes with metrics, deduplicated
 * edges, detected cycles and workspace aggregates).
 *
 * It owns the graph representation (graphology `DirectedGraph`) and delegates
 * cycle detection to {@link tarjanScc}; it performs no file or AST access.
 */
export function buildGraph(
  projects: readonly WorkspaceProject[],
  relations: readonly DependencyRelation[],
): GraphAnalysis {
  const graph = new Graph<NodeAttributes, EdgeAttributes>({
    type: 'directed',
    multi: false,
    allowSelfLoops: false,
  });

  const projectById = new Map<string, WorkspaceProject>();
  for (const project of projects) {
    projectById.set(project.id, project);
    if (!graph.hasNode(project.id)) {
      graph.addNode(project.id, { project });
    }
  }

  aggregateEdges(graph, relations, projectById);

  const { componentOf, componentSizes } = detectComponents(graph);
  const impactById = computeImpact(graph);

  const nodes = buildNodes(graph, projectById, componentOf, impactById);
  const edges = buildEdges(graph, componentOf, componentSizes);
  const circularDependencies = buildCircularDependencies(componentOf, componentSizes, edges);
  const metrics = computeMetrics(projects, edges, componentOf, circularDependencies.length);

  return { nodes, edges, circularDependencies, metrics };
}

function aggregateEdges(
  graph: Graph<NodeAttributes, EdgeAttributes>,
  relations: readonly DependencyRelation[],
  projectById: ReadonlyMap<string, WorkspaceProject>,
): void {
  const merged = new Map<string, { source: string; target: string; kind: DependencyKind; weight: number }>();

  for (const relation of relations) {
    const { source, target } = relation;
    if (source === target) {
      continue;
    }
    if (!projectById.has(source) || !projectById.has(target)) {
      continue;
    }

    const key = `${source}\u0000${target}`;
    const existing = merged.get(key);
    if (existing === undefined) {
      merged.set(key, { source, target, kind: relation.kind, weight: relation.weight });
    } else {
      existing.weight += relation.weight;
      existing.kind = strongerKind(existing.kind, relation.kind);
    }
  }

  for (const edge of merged.values()) {
    graph.addDirectedEdge(edge.source, edge.target, {
      kind: edge.kind,
      weight: edge.weight,
    });
  }
}

function strongerKind(a: DependencyKind, b: DependencyKind): DependencyKind {
  return KIND_PRECEDENCE[a] >= KIND_PRECEDENCE[b] ? a : b;
}

interface ComponentInfo {
  readonly componentOf: ReadonlyMap<string, number>;
  readonly componentSizes: readonly number[];
}

function detectComponents(graph: Graph<NodeAttributes, EdgeAttributes>): ComponentInfo {
  const { components, componentOf } = tarjanScc(graph.nodes(), (node) =>
    graph.outNeighbors(node),
  );
  const componentSizes = components.map((component) => component.length);
  return { componentOf, componentSizes };
}

/**
 * Impact = number of projects that transitively depend on a node. Computed via
 * reverse reachability (BFS over in-neighbours) from each node.
 */
function computeImpact(graph: Graph<NodeAttributes, EdgeAttributes>): Map<string, number> {
  const impact = new Map<string, number>();

  graph.forEachNode((node) => {
    const visited = new Set<string>();
    const queue: string[] = [node];
    while (queue.length > 0) {
      const current = queue.pop() as string;
      for (const dependent of graph.inNeighbors(current)) {
        if (!visited.has(dependent) && dependent !== node) {
          visited.add(dependent);
          queue.push(dependent);
        }
      }
    }
    impact.set(node, visited.size);
  });

  return impact;
}

function buildNodes(
  graph: Graph<NodeAttributes, EdgeAttributes>,
  projectById: ReadonlyMap<string, WorkspaceProject>,
  componentOf: ReadonlyMap<string, number>,
  impactById: ReadonlyMap<string, number>,
): DependencyNode[] {
  const nodes: DependencyNode[] = [];

  graph.forEachNode((id) => {
    const project = projectById.get(id);
    if (project === undefined) {
      return;
    }
    const inDegree = graph.inDegree(id);
    const outDegree = graph.outDegree(id);
    const total = inDegree + outDegree;
    const instability = total === 0 ? 0 : round(outDegree / total, 3);

    nodes.push({
      id,
      project,
      inDegree,
      outDegree,
      instability,
      impact: impactById.get(id) ?? 0,
      componentId: componentOf.get(id) ?? -1,
    });
  });

  return nodes.sort((a, b) => a.id.localeCompare(b.id));
}

function buildEdges(
  graph: Graph<NodeAttributes, EdgeAttributes>,
  componentOf: ReadonlyMap<string, number>,
  componentSizes: readonly number[],
): GraphEdge[] {
  const edges: GraphEdge[] = [];

  graph.forEachDirectedEdge((_edge, attributes, source, target) => {
    const sourceComponent = componentOf.get(source);
    const circular =
      sourceComponent !== undefined &&
      sourceComponent === componentOf.get(target) &&
      (componentSizes[sourceComponent] ?? 0) > 1;

    edges.push({
      id: `${source}->${target}`,
      source,
      target,
      kind: attributes.kind,
      weight: attributes.weight,
      circular,
    });
  });

  return edges.sort((a, b) => a.id.localeCompare(b.id));
}

function buildCircularDependencies(
  componentOf: ReadonlyMap<string, number>,
  componentSizes: readonly number[],
  edges: readonly GraphEdge[],
): CircularDependency[] {
  const membersByComponent = new Map<number, string[]>();
  for (const [node, component] of componentOf) {
    if ((componentSizes[component] ?? 0) > 1) {
      const members = membersByComponent.get(component) ?? [];
      members.push(node);
      membersByComponent.set(component, members);
    }
  }

  const result: CircularDependency[] = [];
  for (const [componentId, members] of membersByComponent) {
    const cycle = [...members].sort((a, b) => a.localeCompare(b));
    const memberSet = new Set(members);
    const cycleEdges = edges.filter(
      (edge) => memberSet.has(edge.source) && memberSet.has(edge.target),
    );
    const totalWeight = cycleEdges.reduce((sum, edge) => sum + edge.weight, 0);
    result.push({
      componentId,
      cycle,
      edges: cycleEdges,
      severity: severityFor(members.length, totalWeight),
    });
  }

  return result.sort((a, b) => b.cycle.length - a.cycle.length);
}

function severityFor(size: number, weight: number): CircularDependency['severity'] {
  if (size >= 5 || weight >= 20) {
    return 'critical';
  }
  if (size >= 4 || weight >= 12) {
    return 'high';
  }
  if (size >= 3 || weight >= 6) {
    return 'medium';
  }
  return 'low';
}

function computeMetrics(
  projects: readonly WorkspaceProject[],
  edges: readonly GraphEdge[],
  componentOf: ReadonlyMap<string, number>,
  circularDependencyCount: number,
): WorkspaceMetrics {
  const projectCount = projects.length;
  const applicationCount = projects.filter((p) => p.type === 'application').length;
  const libraryCount = projects.filter((p) => p.type === 'library').length;

  return {
    projectCount,
    edgeCount: edges.length,
    applicationCount,
    libraryCount,
    circularDependencyCount,
    maxDependencyDepth: longestPathDepth(edges, componentOf),
    averageFanOut: projectCount === 0 ? 0 : round(edges.length / projectCount, 2),
  };
}

/**
 * Longest dependency path measured in hops. Computed over the condensation
 * (SCC DAG) so cycles cannot make the path length diverge.
 */
function longestPathDepth(
  edges: readonly GraphEdge[],
  componentOf: ReadonlyMap<string, number>,
): number {
  const componentCount = new Set(componentOf.values()).size;
  if (componentCount === 0) {
    return 0;
  }

  const adjacency = new Map<number, Set<number>>();
  for (const edge of edges) {
    const from = componentOf.get(edge.source);
    const to = componentOf.get(edge.target);
    if (from === undefined || to === undefined || from === to) {
      continue;
    }
    const successors = adjacency.get(from) ?? new Set<number>();
    successors.add(to);
    adjacency.set(from, successors);
  }

  const memo = new Map<number, number>();
  const depthOf = (component: number): number => {
    const cached = memo.get(component);
    if (cached !== undefined) {
      return cached;
    }
    let best = 0;
    for (const next of adjacency.get(component) ?? []) {
      best = Math.max(best, 1 + depthOf(next));
    }
    memo.set(component, best);
    return best;
  };

  let max = 0;
  for (const component of componentOf.values()) {
    max = Math.max(max, depthOf(component));
  }
  return max;
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
