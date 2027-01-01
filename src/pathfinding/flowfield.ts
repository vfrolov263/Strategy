import { Grid, Point, WALKABLE } from '../types';

const DIRS: Array<{ dx: number; dy: number; cost: number }> = [
  { dx: 1, dy: 0, cost: 1 },
  { dx: -1, dy: 0, cost: 1 },
  { dx: 0, dy: 1, cost: 1 },
  { dx: 0, dy: -1, cost: 1 },
  { dx: 1, dy: 1, cost: Math.SQRT2 },
  { dx: 1, dy: -1, cost: Math.SQRT2 },
  { dx: -1, dy: 1, cost: Math.SQRT2 },
  { dx: -1, dy: -1, cost: Math.SQRT2 },
];

function keyFor(goals: Point[]): string {
  return goals
    .map((g) => `${g.x},${g.y}`)
    .sort()
    .join('|');
}

export function generateFlowField(
  grid: Grid,
  goals: Point[],
  version: number,
): import('../types').FlowField {
  const rows = grid.length;
  const cols = rows > 0 ? grid[0].length : 0;
  const total = rows * cols;
  const INF = Number.POSITIVE_INFINITY;
  const cost = new Float64Array(total).fill(INF);
  const vectorX = new Float64Array(total).fill(0);
  const vectorY = new Float64Array(total).fill(0);

  const walkable = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < cols && y < rows && grid[y][x] === WALKABLE;

  const heap: Array<{ idx: number; cost: number }> = [];
  const push = (idx: number, c: number): void => {
    heap.push({ idx, cost: c });
    heap.sort((a, b) => a.cost - b.cost);
  };

  for (const g of goals) {
    if (!walkable(g.x, g.y)) continue;
    const gi = g.y * cols + g.x;
    cost[gi] = 0;
    push(gi, 0);
  }

  while (heap.length > 0) {
    const cur = heap.shift()!;
    const ci = cur.idx;
    if (cur.cost > cost[ci]) continue;
    const cx = ci % cols;
    const cy = Math.floor(ci / cols);

    for (const d of DIRS) {
      const nx = cx + d.dx;
      const ny = cy + d.dy;
      if (!walkable(nx, ny)) continue;
      if (d.dx !== 0 && d.dy !== 0) {
        if (!walkable(cx + d.dx, cy) || !walkable(cx, cy + d.dy)) continue;
      }
      const ni = ny * cols + nx;
      const nc = cost[ci] + d.cost;
      if (nc < cost[ni]) {
        cost[ni] = nc;
        push(ni, nc);
      }
    }
  }

  // vectors point toward neighbor with lower cost
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      if (!walkable(x, y) || cost[i] === INF) continue;
      if (cost[i] === 0) continue;
      let bestCost = cost[i];
      let bx = 0;
      let by = 0;
      for (const d of DIRS) {
        const nx = x + d.dx;
        const ny = y + d.dy;
        if (!walkable(nx, ny)) continue;
        if (d.dx !== 0 && d.dy !== 0) {
          if (!walkable(x + d.dx, y) || !walkable(x, y + d.dy)) continue;
        }
        const ni = ny * cols + nx;
        if (cost[ni] < bestCost) {
          bestCost = cost[ni];
          bx = d.dx;
          by = d.dy;
        }
      }
      // normalize diagonal
      const len = Math.hypot(bx, by) || 1;
      vectorX[i] = bx / len;
      vectorY[i] = by / len;
    }
  }

  const reachable = goals.some((g) => walkable(g.x, g.y));

  return {
    goals: keyFor(goals),
    version,
    cost,
    vectorX,
    vectorY,
    cols,
    rows,
    reachable,
  };
}

// Simple cache
const cache = new Map<string, import('../types').FlowField>();

export function getFlowField(
  grid: Grid,
  goals: Point[],
  version: number,
): import('../types').FlowField {
  const k = `${version}|${keyFor(goals)}`;
  const cached = cache.get(k);
  if (cached) return cached;
  const f = generateFlowField(grid, goals, version);
  cache.set(k, f);
  // LRU-ish: keep bounded
  if (cache.size > 64) {
    const first = cache.keys().next().value;
    if (first) cache.delete(first);
  }
  return f;
}

export function invalidateFlowFields(): void {
  cache.clear();
}