import { Grid, Point, WALKABLE } from '../types';

interface OpenEntry extends Point {
  f: number;
  g: number;
}

export function astar(grid: Grid, start: Point, goal: Point): Point[] | null {
  const rows = grid.length;
  const cols = rows > 0 ? grid[0].length : 0;

  const inBounds = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < cols && y < rows;

  const walkable = (x: number, y: number): boolean =>
    inBounds(x, y) && grid[y][x] === WALKABLE;

  if (!walkable(start.x, start.y) || !walkable(goal.x, goal.y)) {
    return null;
  }

  const heuristic = (a: Point, b: Point): number =>
    Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

  const total = rows * cols;
  const gScore = new Float64Array(total).fill(Number.POSITIVE_INFINITY);
  const cameFrom = new Int32Array(total).fill(-1);
  const closed = new Uint8Array(total);

  const startIndex = start.y * cols + start.x;
  const goalIndex = goal.y * cols + goal.x;

  gScore[startIndex] = 0;
  const open: OpenEntry[] = [
    { x: start.x, y: start.y, g: 0, f: heuristic(start, goal) },
  ];

  while (open.length > 0) {
    let bestIndex = 0;
    for (let i = 1; i < open.length; i++) {
      if (open[i].f < open[bestIndex].f) {
        bestIndex = i;
      }
    }

    const current = open.splice(bestIndex, 1)[0];
    const currentIndex = current.y * cols + current.x;

    if (currentIndex === goalIndex) {
      const path: Point[] = [];
      let nodeIndex = goalIndex;
      while (nodeIndex !== -1) {
        path.push({ x: nodeIndex % cols, y: Math.floor(nodeIndex / cols) });
        nodeIndex = cameFrom[nodeIndex];
      }
      path.reverse();
      return path;
    }

    closed[currentIndex] = 1;

    const neighbors: Point[] = [
      { x: current.x + 1, y: current.y },
      { x: current.x - 1, y: current.y },
      { x: current.x, y: current.y + 1 },
      { x: current.x, y: current.y - 1 },
    ];

    for (const neighbor of neighbors) {
      const neighborIndex = neighbor.y * cols + neighbor.x;

      if (!walkable(neighbor.x, neighbor.y) || closed[neighborIndex]) {
        continue;
      }

      const tentativeG = current.g + 1;
      const existing = open.find(
        (entry) => entry.x === neighbor.x && entry.y === neighbor.y,
      );

      if (existing) {
        if (tentativeG < existing.g) {
          existing.g = tentativeG;
          existing.f = tentativeG + heuristic(neighbor, goal);
          cameFrom[neighborIndex] = currentIndex;
        }
        continue;
      }

      open.push({
        x: neighbor.x,
        y: neighbor.y,
        g: tentativeG,
        f: tentativeG + heuristic(neighbor, goal),
      });
      cameFrom[neighborIndex] = currentIndex;
    }
  }

  return null;
}
