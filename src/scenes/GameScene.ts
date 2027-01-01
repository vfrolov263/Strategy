import Phaser from 'phaser';
import {
  BLOCKED,
  Point,
  TILE_HEIGHT,
  TILE_WIDTH,
  WALKABLE,
  Unit,
} from '../types';
import { getFlowField } from '../pathfinding/flowfield';
import { parseMapText, type ParsedMap } from '../map/parseMap';

const SPEED = 120; // px/sec
const ARRIVAL_RADIUS = 6;
const SEPARATION_RADIUS = 28;
const SEPARATION_STRENGTH = 60;

export class GameScene extends Phaser.Scene {
  private grid: number[][] = [];
  private units: Unit[] = [];
  private mapCols = 0;
  private mapRows = 0;
  private obstacleVersion = 0;
  private selectionBox: Phaser.GameObjects.Rectangle | null = null;
  private dragStart: { x: number; y: number } | null = null;
  private isDragging = false;

  constructor() {
    super('GameScene');
  }

  preload(): void {
    this.load.text('map', '/map.txt');
  }

  create(): void {
    this.cameras.main.setBackgroundColor(0x1e2430);
    this.cameras.main.setScroll(0, 0);
    this.cameras.main.setZoom(1);

    const mapText = this.cache.text.get('map');
    if (typeof mapText !== 'string') {
      throw new Error(
        'Map file map.txt was not loaded. Place it in the public directory.',
      );
    }

    const map: ParsedMap = parseMapText(mapText);
    this.grid = map.grid;
    this.mapCols = map.cols;
    this.mapRows = map.rows;
    this.drawMap();

    for (const s of map.unitStarts) {
      if (this.isWalkable(s.x, s.y)) this.spawnUnit(s);
    }

    if (this.input.mouse) this.input.mouse.disableContextMenu();
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) =>
      this.handlePointerDown(pointer),
    );
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) =>
      this.handlePointerMove(pointer),
    );
    this.input.on('pointerup', (pointer: Phaser.Input.Pointer) =>
      this.handlePointerUp(pointer),
    );
  }

  update(_time: number, delta: number): void {
    const dt = delta / 1000;
    // spatial hash
    const cellSize = 32;
    const hash = new Map<string, Unit[]>();
    for (const u of this.units) {
      const cx = Math.floor(u.x / cellSize);
      const cy = Math.floor(u.y / cellSize);
      const key = `${cx},${cy}`;
      if (!hash.has(key)) hash.set(key, []);
      hash.get(key)!.push(u);
    }

    for (const u of this.units) {
      if (!u.goal) {
         u.vx *= 0.9;
         u.vy *= 0.9;
         const nx = u.x + u.vx * dt;
         const ny = u.y + u.vy * dt;
         if (this.isPositionWalkable(nx, ny)) {
           u.x = nx;
           u.y = ny;
         } else {
           u.vx = 0;
           u.vy = 0;
         }
         u.rect.setPosition(u.x, u.y);
        continue;
      }

      const field = getFlowField(this.grid, [u.goal], this.obstacleVersion);
      const ci = Math.floor(u.y / TILE_HEIGHT) * this.mapCols + Math.floor(u.x / TILE_WIDTH);
      let dx = 0;
      let dy = 0;
      if (ci >= 0 && ci < field.vectorX.length) {
        dx = field.vectorX[ci];
        dy = field.vectorY[ci];
      }

       // separation
       let sx = 0;
       let sy = 0;
       const cx = Math.floor(u.x / cellSize);
       const cy = Math.floor(u.y / cellSize);
       for (let gx = cx - 1; gx <= cx + 1; gx++) {
         for (let gy = cy - 1; gy <= cy + 1; gy++) {
           const bucket = hash.get(`${gx},${gy}`);
           if (!bucket) continue;
           for (const other of bucket) {
             if (other === u) continue;
             const ox = u.x - other.x;
             const oy = u.y - other.y;
             const dist = Math.hypot(ox, oy);
             if (dist > 0 && dist < SEPARATION_RADIUS) {
               const force = (SEPARATION_RADIUS - dist) / SEPARATION_RADIUS;
               sx += (ox / dist) * force;
               sy += (oy / dist) * force;
             }
           }
         }
       }

       const oldX = u.x;
       const oldY = u.y;

       // hard separation: push overlapping units apart
       let pushX = 0;
       let pushY = 0;
       for (const other of this.units) {
         if (other === u) continue;
         const ox = u.x - other.x;
         const oy = u.y - other.y;
         const dist = Math.hypot(ox, oy);
         const minDist = TILE_WIDTH * 0.8;
         if (dist > 0 && dist < minDist) {
           const push = (minDist - dist) / 2;
           pushX += (ox / dist) * push;
           pushY += (oy / dist) * push;
         }
       }

       const dvx = dx * SPEED + sx * SEPARATION_STRENGTH;
       const dvy = dy * SPEED + sy * SEPARATION_STRENGTH;

       // steer toward desired
       u.vx += (dvx - u.vx) * 0.15;
       u.vy += (dvy - u.vy) * 0.15;

       // cap speed
       const sp = Math.hypot(u.vx, u.vy);
       const maxSp = SPEED * 1.2;
       if (sp > maxSp) {
         u.vx = (u.vx / sp) * maxSp;
         u.vy = (u.vy / sp) * maxSp;
       }

       // integrate with collision resolution against blocked tiles (axis sliding)
       const vx = u.vx * dt;
       const vy = u.vy * dt;
       const nx = oldX + vx + pushX;
       const ny = oldY + vy + pushY;

       if (!this.isPositionWalkable(nx, ny)) {
         const xOnlyX = oldX + vx;
         if (this.isPositionWalkable(xOnlyX, oldY)) {
           u.x = xOnlyX;
           u.y = oldY;
         } else if (this.isPositionWalkable(oldX, oldY + vy)) {
           u.x = oldX;
           u.y = oldY + vy;
         } else {
           u.x = oldX;
           u.y = oldY;
           u.vx = 0;
           u.vy = 0;
         }
       } else {
         u.x = nx;
         u.y = ny;
       }

       // clamp bounds
u.x = Math.max(TILE_WIDTH / 2, Math.min(this.mapCols * TILE_WIDTH - TILE_WIDTH / 2, u.x));
        u.y = Math.max(TILE_HEIGHT / 2, Math.min(this.mapRows * TILE_HEIGHT - TILE_HEIGHT / 2, u.y));

      // arrival check
      const goalPx = (u.goal.x + 0.5) * TILE_WIDTH;
      const goalPy = (u.goal.y + 0.5) * TILE_HEIGHT;
      if (Math.hypot(u.x - goalPx, u.y - goalPy) < ARRIVAL_RADIUS) {
        u.goal = null;
        u.vx = 0;
        u.vy = 0;
      }

      u.rect.setPosition(u.x, u.y);
    }
  }

  private spawnUnit(start: Point): void {
    const rect = this.add.rectangle(
      (start.x + 0.5) * TILE_WIDTH,
      (start.y + 0.5) * TILE_HEIGHT,
      TILE_WIDTH - 6,
      TILE_HEIGHT - 6,
      0x4da3ff,
    );
    rect.setOrigin(0.5);
    rect.setStrokeStyle(2, 0xffffff);
    this.units.push({
      id: this.units.length,
      x: (start.x + 0.5) * TILE_WIDTH,
      y: (start.y + 0.5) * TILE_HEIGHT,
      vx: 0,
      vy: 0,
      goal: null,
      rect,
      selected: false,
    });
  }

  private drawMap(): void {
    for (let y = 0; y < this.grid.length; y++) {
      for (let x = 0; x < this.grid[y].length; x++) {
        if (this.grid[y][x] !== BLOCKED) continue;
        this.add
          .rectangle(
            (x + 0.5) * TILE_WIDTH,
            (y + 0.5) * TILE_HEIGHT,
            TILE_WIDTH,
            TILE_HEIGHT,
            0x8b6b4a,
          )
          .setStrokeStyle(1, 0x5c4632);
      }
    }

    const grid = this.add.graphics();
    grid.lineStyle(1, 0x2c3444, 1);

    for (let x = 0; x <= this.mapCols; x++) {
      grid.lineBetween(x * TILE_WIDTH, 0, x * TILE_WIDTH, this.mapRows * TILE_HEIGHT);
    }

    for (let y = 0; y <= this.mapRows; y++) {
      grid.lineBetween(0, y * TILE_HEIGHT, this.mapCols * TILE_WIDTH, y * TILE_HEIGHT);
    }
  }

  private handlePointerDown(pointer: Phaser.Input.Pointer): void {
    if (pointer.rightButtonDown()) {
      const tileX = Math.floor(pointer.worldX / TILE_WIDTH);
      const tileY = Math.floor(pointer.worldY / TILE_HEIGHT);
      if (!this.isWalkable(tileX, tileY)) return;
      for (const u of this.units) {
        if (u.selected) u.goal = { x: tileX, y: tileY };
      }
      return;
    }
    // LMB
    this.dragStart = { x: pointer.worldX, y: pointer.worldY };
    this.isDragging = false;
  }

  private handlePointerMove(pointer: Phaser.Input.Pointer): void {
    if (!this.dragStart || !pointer.leftButtonDown()) return;
    const dx = pointer.worldX - this.dragStart.x;
    const dy = pointer.worldY - this.dragStart.y;
    if (!this.isDragging && Math.hypot(dx, dy) > 5) this.isDragging = true;
    if (!this.isDragging) return;
    if (!this.selectionBox) {
      this.selectionBox = this.add.rectangle(0, 0, 0, 0, 0x00ff00, 0.15);
      this.selectionBox.setOrigin(0, 0);
      this.selectionBox.setStrokeStyle(1, 0x00ff00);
    }
    const x = Math.min(this.dragStart.x, pointer.worldX);
    const y = Math.min(this.dragStart.y, pointer.worldY);
    const w = Math.abs(dx);
    const h = Math.abs(dy);
    this.selectionBox.setPosition(x, y);
    this.selectionBox.setSize(w, h);
  }

  private handlePointerUp(pointer: Phaser.Input.Pointer): void {
    if (pointer.rightButtonReleased()) return;
    if (!this.dragStart) return;
    const additive = pointer.event.shiftKey;
    if (!this.isDragging) {
      // click
      const hit = this.findUnitAt(pointer.worldX, pointer.worldY);
      if (hit) {
        if (!additive) this.clearSelection();
        this.setSelected(hit, true);
      } else {
        if (!additive) this.clearSelection();
      }
    } else {
      // box
      const x1 = Math.min(this.dragStart.x, pointer.worldX);
      const y1 = Math.min(this.dragStart.y, pointer.worldY);
      const x2 = Math.max(this.dragStart.x, pointer.worldX);
      const y2 = Math.max(this.dragStart.y, pointer.worldY);
      if (!additive) this.clearSelection();
      for (const u of this.units) {
        if (u.x >= x1 && u.x <= x2 && u.y >= y1 && u.y <= y2) {
          this.setSelected(u, true);
        }
      }
    }
    this.dragStart = null;
    this.isDragging = false;
    if (this.selectionBox) {
      this.selectionBox.destroy();
      this.selectionBox = null;
    }
  }

  private findUnitAt(x: number, y: number): Unit | null {
    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i];
      if (Math.hypot(u.x - x, u.y - y) <= TILE_WIDTH / 2) return u;
    }
    return null;
  }

  private setSelected(u: Unit, value: boolean): void {
    u.selected = value;
    if (value) {
      u.rect.setFillStyle(0x1a3d1a, 0.6);
      u.rect.setStrokeStyle(3, 0x00ff00);
    } else {
      u.rect.setFillStyle(0x4da3ff, 1);
      u.rect.setStrokeStyle(2, 0xffffff);
    }
  }

  private clearSelection(): void {
    for (const u of this.units) this.setSelected(u, false);
  }

  private isPositionWalkable(px: number, py: number): boolean {
    const tx = Math.floor(px / TILE_WIDTH);
    const ty = Math.floor(py / TILE_HEIGHT);
    return this.isWalkable(tx, ty);
  }

  private isWalkable(x: number, y: number): boolean {
    return (
      x >= 0 &&
      y >= 0 &&
      y < this.grid.length &&
      x < this.grid[y].length &&
      this.grid[y][x] === WALKABLE
    );
  }
}