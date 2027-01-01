import { BLOCKED, Grid, Point, WALKABLE } from '../types';

export interface ParsedMap {
  grid: Grid;
  unitStarts: Point[];
  enemyStarts: Point[];
  cols: number;
  rows: number;
}

const VALID = new Set(['0', 't', 'u', 'e', ' ', '\t']);

export function parseMapText(text: string): ParsedMap {
  const lines = text.split(/\r\n|\r|\n/);
  let last = lines.length;
  while (last > 0 && lines[last - 1].trim() === '') last--;
  const rows = lines.slice(0, last);

  let cols = 0;
  for (const line of rows) cols = Math.max(cols, line.length);

  const grid: Grid = Array.from({ length: rows.length }, () =>
    Array<number>(cols).fill(WALKABLE),
  );
  const unitStarts: Point[] = [];
  const enemyStarts: Point[] = [];

  for (let y = 0; y < rows.length; y++) {
    const line = rows[y];
    for (let x = 0; x < line.length; x++) {
      const ch = line[x];
      if (ch === 'u' || ch === 'U') {
        grid[y][x] = WALKABLE;
        unitStarts.push({ x, y });
      } else if (ch === 'e' || ch === 'E') {
        grid[y][x] = WALKABLE;
        enemyStarts.push({ x, y });
      } else if (ch === 't' || ch === 'T') {
        grid[y][x] = BLOCKED;
      } else if (VALID.has(ch)) {
        grid[y][x] = WALKABLE;
      } else {
        throw new Error(
          `Invalid map character "${ch}" at line ${y + 1}, column ${x + 1}. Expected 0, t, u or e.`,
        );
      }
    }
  }

  return { grid, unitStarts, enemyStarts, cols, rows: rows.length };
}