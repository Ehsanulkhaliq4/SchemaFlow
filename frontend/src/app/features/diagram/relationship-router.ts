import { Graph, type EdgeView } from '@antv/x6';

interface RoutePoint {
  x: number;
  y: number;
}

interface ObstacleRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface SmartRouterOptions {
  padding?: number;
  stub?: number;
  turnPenalty?: number;
  [key: string]: unknown;
}

const TOLERANCE = 0.01;

function roundCoordinate(value: number): number {
  return Math.round(value * 100) / 100;
}

function roundPoint(point: RoutePoint): RoutePoint {
  return { x: roundCoordinate(point.x), y: roundCoordinate(point.y) };
}

function samePoint(first: RoutePoint, second: RoutePoint): boolean {
  return Math.abs(first.x - second.x) <= TOLERANCE && Math.abs(first.y - second.y) <= TOLERANCE;
}

function strictlyInside(point: RoutePoint, rect: ObstacleRect): boolean {
  return (
    point.x > rect.left + 0.5 &&
    point.x < rect.right - 0.5 &&
    point.y > rect.top + 0.5 &&
    point.y < rect.bottom - 0.5
  );
}

function segmentBlocked(first: RoutePoint, second: RoutePoint, rects: ObstacleRect[]): boolean {
  if (Math.abs(first.y - second.y) <= TOLERANCE) {
    const y = first.y;
    const left = Math.min(first.x, second.x);
    const right = Math.max(first.x, second.x);
    for (const rect of rects) {
      if (
        y > rect.top + 0.5 &&
        y < rect.bottom - 0.5 &&
        left < rect.right - 0.5 &&
        right > rect.left + 0.5
      ) {
        return true;
      }
    }
    return false;
  }
  if (Math.abs(first.x - second.x) <= TOLERANCE) {
    const x = first.x;
    const top = Math.min(first.y, second.y);
    const bottom = Math.max(first.y, second.y);
    for (const rect of rects) {
      if (
        x > rect.left + 0.5 &&
        x < rect.right - 0.5 &&
        top < rect.bottom - 0.5 &&
        bottom > rect.top + 0.5
      ) {
        return true;
      }
    }
    return false;
  }
  return true;
}

function uniqueSorted(values: number[]): number[] {
  const sorted = [...values].sort((left, right) => left - right);
  const result: number[] = [];
  for (const value of sorted) {
    if (result.length === 0 || Math.abs(result[result.length - 1] - value) > TOLERANCE) {
      result.push(value);
    }
  }
  return result;
}

function simplifyRoute(points: RoutePoint[]): RoutePoint[] {
  const deduped: RoutePoint[] = [];
  for (const point of points) {
    if (deduped.length === 0 || !samePoint(deduped[deduped.length - 1], point)) {
      deduped.push(point);
    }
  }
  if (deduped.length <= 2) {
    return deduped;
  }
  const simplified: RoutePoint[] = [deduped[0]];
  for (let index = 1; index < deduped.length - 1; index += 1) {
    const previous = simplified[simplified.length - 1];
    const current = deduped[index];
    const next = deduped[index + 1];
    const collinearX =
      Math.abs(previous.x - current.x) <= TOLERANCE &&
      Math.abs(current.x - next.x) <= TOLERANCE;
    const collinearY =
      Math.abs(previous.y - current.y) <= TOLERANCE &&
      Math.abs(current.y - next.y) <= TOLERANCE;
    if (!collinearX && !collinearY) {
      simplified.push(current);
    }
  }
  simplified.push(deduped[deduped.length - 1]);
  return simplified;
}

class MinHeap {
  private readonly states: number[] = [];
  private readonly costs: number[] = [];

  get size(): number {
    return this.states.length;
  }

  push(state: number, cost: number): void {
    this.states.push(state);
    this.costs.push(cost);
    let index = this.states.length - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (this.costs[parent] <= cost) {
        break;
      }
      this.states[index] = this.states[parent];
      this.costs[index] = this.costs[parent];
      index = parent;
    }
    this.states[index] = state;
    this.costs[index] = cost;
  }

  pop(): { state: number; cost: number } | null {
    if (this.states.length === 0) {
      return null;
    }
    const state = this.states[0];
    const cost = this.costs[0];
    const lastState = this.states.pop()!;
    const lastCost = this.costs.pop()!;
    if (this.states.length > 0) {
      let index = 0;
      const length = this.states.length;
      while (true) {
        const left = index * 2 + 1;
        const right = left + 1;
        let smallest = index;
        let smallestCost = lastCost;
        if (left < length && this.costs[left] < smallestCost) {
          smallest = left;
          smallestCost = this.costs[left];
        }
        if (right < length && this.costs[right] < smallestCost) {
          smallest = right;
          smallestCost = this.costs[right];
        }
        if (smallest === index) {
          break;
        }
        this.states[index] = this.states[smallest];
        this.costs[index] = this.costs[smallest];
        index = smallest;
      }
      this.states[index] = lastState;
      this.costs[index] = lastCost;
    }
    return { state, cost };
  }
}

const NEIGHBOR_DIRECTIONS: Array<{ dx: number; dy: number }> = [
  { dx: 1, dy: 0 },
  { dx: -1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: 0, dy: -1 },
];

function routeLeg(
  start: RoutePoint,
  end: RoutePoint,
  obstacles: ObstacleRect[],
  turnPenalty: number,
): RoutePoint[] | null {
  if (samePoint(start, end)) {
    return [start];
  }
  const activeObstacles = obstacles.filter(
    (rect) => !strictlyInside(start, rect) && !strictlyInside(end, rect),
  );
  const xs = uniqueSorted([
    start.x,
    end.x,
    ...activeObstacles.flatMap((rect) => [rect.left, rect.right]),
  ]);
  const ys = uniqueSorted([
    start.y,
    end.y,
    ...activeObstacles.flatMap((rect) => [rect.top, rect.bottom]),
  ]);
  const nx = xs.length;
  const ny = ys.length;
  const findIndex = (values: number[], target: number): number => {
    for (let index = 0; index < values.length; index += 1) {
      if (Math.abs(values[index] - target) <= TOLERANCE) {
        return index;
      }
    }
    return -1;
  };
  const startX = findIndex(xs, start.x);
  const startY = findIndex(ys, start.y);
  const endX = findIndex(xs, end.x);
  const endY = findIndex(ys, end.y);
  if (startX < 0 || startY < 0 || endX < 0 || endY < 0) {
    return null;
  }

  const cellCount = nx * ny;
  const blocked = new Uint8Array(cellCount);
  for (let iy = 0; iy < ny; iy += 1) {
    for (let ix = 0; ix < nx; ix += 1) {
      const point = { x: xs[ix], y: ys[iy] };
      if (activeObstacles.some((rect) => strictlyInside(point, rect))) {
        blocked[iy * nx + ix] = 1;
      }
    }
  }

  const startCell = startY * nx + startX;
  const endCell = endY * nx + endX;
  const stateCount = cellCount * 5;
  const costs = new Float64Array(stateCount).fill(Number.POSITIVE_INFINITY);
  const parents = new Int32Array(stateCount).fill(-1);
  const closed = new Uint8Array(stateCount);
  const heap = new MinHeap();
  const heuristic = (cell: number): number => {
    const ix = cell % nx;
    const iy = Math.floor(cell / nx);
    return Math.abs(xs[ix] - end.x) + Math.abs(ys[iy] - end.y);
  };
  const startState = startCell * 5 + 4;
  costs[startState] = 0;
  heap.push(startState, heuristic(startCell));

  let goalState = -1;
  while (heap.size > 0) {
    const current = heap.pop()!;
    const state = current.state;
    if (closed[state]) {
      continue;
    }
    closed[state] = 1;
    const cell = Math.floor(state / 5);
    const direction = state % 5;
    if (cell === endCell) {
      goalState = state;
      break;
    }
    const ix = cell % nx;
    const iy = Math.floor(cell / nx);
    const currentPoint = { x: xs[ix], y: ys[iy] };
    for (let nextDirection = 0; nextDirection < 4; nextDirection += 1) {
      const offset = NEIGHBOR_DIRECTIONS[nextDirection];
      const nextX = ix + offset.dx;
      const nextY = iy + offset.dy;
      if (nextX < 0 || nextX >= nx || nextY < 0 || nextY >= ny) {
        continue;
      }
      const nextCell = nextY * nx + nextX;
      if (blocked[nextCell] && nextCell !== endCell) {
        continue;
      }
      const nextPoint = { x: xs[nextX], y: ys[nextY] };
      if (segmentBlocked(currentPoint, nextPoint, activeObstacles)) {
        continue;
      }
      const length = Math.abs(nextPoint.x - currentPoint.x) + Math.abs(nextPoint.y - currentPoint.y);
      const turn =
        direction !== 4 && direction !== nextDirection ? turnPenalty : 0;
      const nextCost = costs[state] + length + turn;
      const nextState = nextCell * 5 + nextDirection;
      if (nextCost < costs[nextState]) {
        costs[nextState] = nextCost;
        parents[nextState] = state;
        heap.push(nextState, nextCost + heuristic(nextCell));
      }
    }
  }

  if (goalState < 0) {
    return null;
  }
  const path: RoutePoint[] = [];
  let cursor = goalState;
  while (cursor >= 0) {
    const cell = Math.floor(cursor / 5);
    const ix = cell % nx;
    const iy = Math.floor(cell / nx);
    path.push({ x: xs[ix], y: ys[iy] });
    cursor = parents[cursor];
  }
  return simplifyRoute(path.reverse());
}

function fallbackLeg(start: RoutePoint, end: RoutePoint): RoutePoint[] {
  if (
    Math.abs(start.x - end.x) <= TOLERANCE ||
    Math.abs(start.y - end.y) <= TOLERANCE
  ) {
    return [start, end];
  }
  const midX = roundCoordinate((start.x + end.x) / 2);
  return simplifyRoute([
    start,
    { x: midX, y: start.y },
    { x: midX, y: end.y },
    end,
  ]);
}

/**
 * Obstacle-aware orthogonal router for entity cards. It leaves the right-side
 * output port horizontally, approaches the left-side input port horizontally,
 * and routes around every table (including the two endpoint tables) with a
 * consistent clearance. Persisted user bend points are honoured as waypoints.
 */
export function erdSmartRouter(
  vertices: Array<{ x: number; y: number }>,
  options: SmartRouterOptions,
  edgeView: EdgeView,
): RoutePoint[] {
  const graph = edgeView.graph;
  const padding = typeof options?.padding === 'number' ? options.padding : 16;
  const stub = typeof options?.stub === 'number' ? options.stub : padding + 10;
  const turnPenalty = typeof options?.turnPenalty === 'number' ? options.turnPenalty : 18;
  const rawSourceAnchor = edgeView.sourceAnchor;
  const rawTargetAnchor = edgeView.targetAnchor;
  if (!rawSourceAnchor || !rawTargetAnchor) {
    return vertices.map((point) => roundPoint(point));
  }
  const sourceAnchor = roundPoint(rawSourceAnchor);
  const targetAnchor = roundPoint(rawTargetAnchor);
  const sourceStub = { x: roundCoordinate(sourceAnchor.x + stub), y: sourceAnchor.y };
  const targetStub = { x: roundCoordinate(targetAnchor.x - stub), y: targetAnchor.y };

  const obstacles: ObstacleRect[] = [];
  for (const node of graph.getNodes()) {
    if (!node.isVisible() || node.shape !== 'erd-table') {
      continue;
    }
    const bbox = node.getBBox();
    obstacles.push({
      left: roundCoordinate(bbox.x - padding),
      top: roundCoordinate(bbox.y - padding),
      right: roundCoordinate(bbox.x + bbox.width + padding),
      bottom: roundCoordinate(bbox.y + bbox.height + padding),
    });
  }

  const waypoints = vertices
    .map((point) => roundPoint(point))
    .filter((point) => !samePoint(point, sourceStub) && !samePoint(point, targetStub));
  const stops = [sourceStub, ...waypoints, targetStub];
  const route: RoutePoint[] = [sourceAnchor];
  for (let index = 0; index < stops.length - 1; index += 1) {
    const start = stops[index];
    const end = stops[index + 1];
    const leg = routeLeg(start, end, obstacles, turnPenalty) ?? fallbackLeg(start, end);
    for (const point of leg) {
      if (route.length === 0 || !samePoint(route[route.length - 1], point)) {
        route.push(point);
      }
    }
  }
  if (!samePoint(route[route.length - 1], targetAnchor)) {
    route.push(targetAnchor);
  }
  return simplifyRoute(route);
}

let registered = false;

export function registerSmartRelationshipRouter(): void {
  if (registered) {
    return;
  }
  registered = true;
  Graph.registerRouter(
    'erd-smart',
    erdSmartRouter as unknown as Parameters<typeof Graph.registerRouter>[1],
    true,
  );
}
