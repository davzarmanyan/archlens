/**
 * Tarjan's strongly-connected-components algorithm.
 *
 * Implemented iteratively (explicit work stack) so it stays safe on deep
 * dependency graphs where a recursive version would overflow the call stack.
 * It is deliberately graph-library agnostic: callers pass the node set and a
 * successor function, keeping this module free of any graphology coupling.
 */

export interface SccResult {
  /**
   * Strongly-connected components. Each inner array is one component; a
   * component with more than one member (or a single member with a self-loop)
   * denotes a cycle. Components are emitted in reverse topological order — a
   * component always appears before the components it depends on.
   */
  readonly components: readonly (readonly string[])[];
  /** Maps every node to the index of its component in {@link components}. */
  readonly componentOf: ReadonlyMap<string, number>;
}

interface Frame {
  readonly node: string;
  readonly successors: Iterator<string>;
}

/**
 * Compute the strongly-connected components of a directed graph.
 *
 * @param nodes      All node ids in the graph.
 * @param successors Yields the direct successors (out-neighbours) of a node.
 */
export function tarjanScc(
  nodes: readonly string[],
  successors: (node: string) => Iterable<string>,
): SccResult {
  let counter = 0;
  const indexOf = new Map<string, number>();
  const lowLink = new Map<string, number>();
  const onStack = new Set<string>();
  const tarjanStack: string[] = [];
  const components: string[][] = [];
  const componentOf = new Map<string, number>();

  for (const start of nodes) {
    if (indexOf.has(start)) {
      continue;
    }

    const workStack: Frame[] = [];
    open(start);
    workStack.push({ node: start, successors: successors(start)[Symbol.iterator]() });

    while (workStack.length > 0) {
      const frame = workStack[workStack.length - 1];
      const { node } = frame;
      let descended = false;

      let step = frame.successors.next();
      while (!step.done) {
        const next = step.value;
        if (!indexOf.has(next)) {
          open(next);
          workStack.push({ node: next, successors: successors(next)[Symbol.iterator]() });
          descended = true;
          break;
        }
        if (onStack.has(next)) {
          lowLink.set(node, Math.min(getLow(node), getIndex(next)));
        }
        step = frame.successors.next();
      }

      if (descended) {
        continue;
      }

      // Root of an SCC: pop it off the Tarjan stack.
      if (getLow(node) === getIndex(node)) {
        const component: string[] = [];
        const componentId = components.length;
        let popped: string;
        do {
          popped = tarjanStack.pop() as string;
          onStack.delete(popped);
          component.push(popped);
          componentOf.set(popped, componentId);
        } while (popped !== node);
        components.push(component);
      }

      workStack.pop();
      const parent = workStack[workStack.length - 1];
      if (parent) {
        lowLink.set(parent.node, Math.min(getLow(parent.node), getLow(node)));
      }
    }
  }

  return { components, componentOf };

  function open(node: string): void {
    indexOf.set(node, counter);
    lowLink.set(node, counter);
    counter += 1;
    tarjanStack.push(node);
    onStack.add(node);
  }

  function getIndex(node: string): number {
    return indexOf.get(node) as number;
  }

  function getLow(node: string): number {
    return lowLink.get(node) as number;
  }
}
