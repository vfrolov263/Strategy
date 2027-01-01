import Phaser from 'phaser';
import {
  BLOCKED,
  Point,
  TILE_HEIGHT,
  TILE_WIDTH,
  WALKABLE,
  Unit,
  UnitKind,
  type CombatConfig,
} from '../types';
import { getFlowField } from '../pathfinding/flowfield';
import { parseMapText, type ParsedMap } from '../map/parseMap';
import { enemyConfig } from '../config/enemy';
import { playerConfig } from '../config/player';

const ARRIVAL_RADIUS = 6;
const CELL_SIZE = TILE_WIDTH;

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
      if (this.isWalkable(s.x, s.y)) this.spawnUnit(s, 'player');
    }
    for (const s of map.enemyStarts) {
      if (this.isWalkable(s.x, s.y)) this.spawnUnit(s, 'enemy');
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
    const hash = new Map<string, Unit[]>();
    for (const u of this.units) {
      const cx = Math.floor(u.x / CELL_SIZE);
      const cy = Math.floor(u.y / CELL_SIZE);
      const key = `${cx},${cy}`;
      if (!hash.has(key)) hash.set(key, []);
      hash.get(key)!.push(u);
    }

    for (const u of this.units) {
      u.fireCooldown = Math.max(0, u.fireCooldown - dt);

      if (u.kind === 'enemy') {
        u.aiTimer -= dt;
        if (u.aiTimer <= 0) {
          u.goal = this.computeEnemyGoal(u, hash);
          u.aiTimer = enemyConfig.goalUpdateInterval;
        }

        if (!u.goal) u.goal = this.computeEnemyGoal(u, hash);
      }

      const config = u.kind === 'enemy' ? enemyConfig : playerConfig;
      const target = this.findTarget(u, config.detectionRange);
      if (
        target &&
        this.distance(u, target) <= config.attackRange &&
        this.hasLineOfSight(u.x, u.y, target.x, target.y) &&
        u.fireCooldown <= 0
      ) {
        this.tryAttack(u, target, config);
      }

      const speed =
        u.kind === 'enemy' ? enemyConfig.moveSpeed : playerConfig.moveSpeed;
      const separationRadius =
        u.kind === 'enemy'
          ? enemyConfig.separationRadius
          : playerConfig.separationRadius;
      const separationStrength =
        u.kind === 'enemy'
          ? enemyConfig.separationStrength
          : playerConfig.separationStrength;

      this.moveUnit(
        u,
        u.goal,
        speed,
        separationRadius,
        separationStrength,
        hash,
        dt,
        u.kind !== 'enemy',
      );
    }

    this.removeDeadUnits();
  }

  private moveUnit(
    u: Unit,
    goal: Point | null,
    speed: number,
    separationRadius: number,
    separationStrength: number,
    hash: Map<string, Unit[]>,
    dt: number,
    clearOnArrival: boolean,
  ): void {
    if (!goal) {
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
      return;
    }

    const field = getFlowField(this.grid, [goal], this.obstacleVersion);
    const ci =
      Math.floor(u.y / TILE_HEIGHT) * this.mapCols +
      Math.floor(u.x / TILE_WIDTH);
    let dx = 0;
    let dy = 0;
    if (ci >= 0 && ci < field.vectorX.length) {
      dx = field.vectorX[ci];
      dy = field.vectorY[ci];
    }

    let sx = 0;
    let sy = 0;
    const cx = Math.floor(u.x / CELL_SIZE);
    const cy = Math.floor(u.y / CELL_SIZE);
    for (let gx = cx - 1; gx <= cx + 1; gx++) {
      for (let gy = cy - 1; gy <= cy + 1; gy++) {
        const bucket = hash.get(`${gx},${gy}`);
        if (!bucket) continue;
        for (const other of bucket) {
          if (other === u) continue;
          const ox = u.x - other.x;
          const oy = u.y - other.y;
          const dist = Math.hypot(ox, oy);
          if (dist > 0 && dist < separationRadius) {
            const force = (separationRadius - dist) / separationRadius;
            sx += (ox / dist) * force;
            sy += (oy / dist) * force;
          }
        }
      }
    }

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

    const dvx = dx * speed + sx * separationStrength;
    const dvy = dy * speed + sy * separationStrength;

    u.vx += (dvx - u.vx) * 0.15;
    u.vy += (dvy - u.vy) * 0.15;

    const sp = Math.hypot(u.vx, u.vy);
    const maxSp = speed * 1.2;
    if (sp > maxSp) {
      u.vx = (u.vx / sp) * maxSp;
      u.vy = (u.vy / sp) * maxSp;
    }

    const vx = u.vx * dt;
    const vy = u.vy * dt;
    const oldX = u.x;
    const oldY = u.y;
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

    u.x = Math.max(
      TILE_WIDTH / 2,
      Math.min(this.mapCols * TILE_WIDTH - TILE_WIDTH / 2, u.x),
    );
    u.y = Math.max(
      TILE_HEIGHT / 2,
      Math.min(this.mapRows * TILE_HEIGHT - TILE_HEIGHT / 2, u.y),
    );

    const goalPx = (goal.x + 0.5) * TILE_WIDTH;
    const goalPy = (goal.y + 0.5) * TILE_HEIGHT;
    if (Math.hypot(u.x - goalPx, u.y - goalPy) < ARRIVAL_RADIUS) {
      if (clearOnArrival) {
        u.goal = null;
      }
      u.vx = 0;
      u.vy = 0;
    }

    u.rect.setPosition(u.x, u.y);
  }

  private computeEnemyGoal(u: Unit, hash: Map<string, Unit[]>): Point {
    const centroid = this.getLocalGroupCentroid(u, hash);
    const target = this.findTarget(u);

    if (!target) {
      const gx = u.x + (centroid.x - u.x) * enemyConfig.groupCohesion;
      const gy = u.y + (centroid.y - u.y) * enemyConfig.groupCohesion;
      return this.closestWalkableTile(gx, gy);
    }

    const targetX = target.x;
    const targetY = target.y;
    const targetLos = this.hasLineOfSight(u.x, u.y, targetX, targetY);
    const inRange = this.distance(u, target) <= enemyConfig.attackRange;

    if (targetLos && inRange) {
      return { x: Math.floor(u.x / TILE_WIDTH), y: Math.floor(u.y / TILE_HEIGHT) };
    }

    if (!targetLos) {
      return this.closestWalkableTile(targetX, targetY);
    }

    const dx = centroid.x - targetX;
    const dy = centroid.y - targetY;
    const len = Math.hypot(dx, dy);
    let nx = 0;
    let ny = 0;
    if (len > 0.001) {
      nx = dx / len;
      ny = dy / len;
    } else {
      nx = u.x - targetX;
      ny = u.y - targetY;
      const nl = Math.hypot(nx, ny);
      if (nl > 0.001) {
        nx /= nl;
        ny /= nl;
      } else {
        nx = 1;
        ny = 0;
      }
    }

    const goalX = targetX + nx * enemyConfig.attackRange;
    const goalY = targetY + ny * enemyConfig.attackRange;
    return this.closestWalkableTile(goalX, goalY);
  }

  private getLocalGroupCentroid(
    u: Unit,
    hash: Map<string, Unit[]>,
  ): Point {
    const radiusCells = Math.ceil(enemyConfig.groupRadius / CELL_SIZE);
    const cx = Math.floor(u.x / CELL_SIZE);
    const cy = Math.floor(u.y / CELL_SIZE);
    let sumX = 0;
    let sumY = 0;
    let count = 0;

    for (let gx = cx - radiusCells; gx <= cx + radiusCells; gx++) {
      for (let gy = cy - radiusCells; gy <= cy + radiusCells; gy++) {
        const bucket = hash.get(`${gx},${gy}`);
        if (!bucket) continue;
        for (const other of bucket) {
          if (other.kind !== 'enemy') continue;
          const dist = Math.hypot(other.x - u.x, other.y - u.y);
          if (dist <= enemyConfig.groupRadius) {
            sumX += other.x;
            sumY += other.y;
            count++;
          }
        }
      }
    }

    if (count === 0) return { x: u.x, y: u.y };
    return { x: sumX / count, y: sumY / count };
  }

  private findTarget(
    u: Unit,
    detectionRange = enemyConfig.detectionRange,
  ): Unit | null {
    let bestLos: Unit | null = null;
    let bestLosDistance = Number.POSITIVE_INFINITY;
    let bestAny: Unit | null = null;
    let bestAnyDistance = Number.POSITIVE_INFINITY;

    for (const other of this.units) {
      if (other.kind === u.kind || other.hp <= 0) continue;
      const distance = Math.hypot(other.x - u.x, other.y - u.y);
      if (distance > detectionRange) continue;

      if (distance < bestAnyDistance) {
        bestAny = other;
        bestAnyDistance = distance;
      }

      const targetX = other.x;
      const targetY = other.y;
      if (
        this.hasLineOfSight(u.x, u.y, targetX, targetY) &&
        distance < bestLosDistance
      ) {
        bestLos = other;
        bestLosDistance = distance;
      }
    }

    return bestLos ?? bestAny;
  }

  private distance(u: Unit, other: Unit): number {
    return Math.hypot(other.x - u.x, other.y - u.y);
  }

  private hasLineOfSight(x1: number, y1: number, x2: number, y2: number): boolean {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    if (dist === 0) return true;

    const steps = Math.max(1, Math.ceil(dist / 4));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = Math.floor((x1 + dx * t) / TILE_WIDTH);
      const y = Math.floor((y1 + dy * t) / TILE_HEIGHT);
      if (!this.isWalkable(x, y)) return false;
    }
    return true;
  }

  private tryAttack(u: Unit, target: Unit, config: CombatConfig): void {
    const targetX = target.x;
    const targetY = target.y;
    const baseAngle = Math.atan2(targetY - u.y, targetX - u.x);
    const error =
      ((Math.random() * 2 - 1) * config.aimErrorDegrees * Math.PI) / 180;
    const angle = baseAngle + error;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);

    const toX = targetX - u.x;
    const toY = targetY - u.y;
    const forward = dx * toX + dy * toY;
    const perp = Math.abs(dx * toY - dy * toX);
    const aimed = forward > 0 && perp <= config.hitRadius;
    const hit = aimed && Math.random() < config.accuracy;

    const distance = Math.hypot(toX, toY);
    this.createTracer(
      u.x,
      u.y,
      u.x + dx * distance,
      u.y + dy * distance,
      hit,
    );

    if (hit) {
      target.hp -= config.damage;
    }

    u.fireCooldown =
      config.fireIntervalMin +
      Math.random() * (config.fireIntervalMax - config.fireIntervalMin);
  }

  private createTracer(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    hit: boolean,
  ): void {
    const tracer = this.add.graphics();
    tracer.lineStyle(2, hit ? 0xffffff : 0xffb3b3, 0.9);
    tracer.lineBetween(x1, y1, x2, y2);
    this.tweens.add({
      targets: tracer,
      alpha: 0,
      duration: 120,
      onComplete: () => tracer.destroy(),
    });
  }

  private closestWalkableTile(px: number, py: number): Point {
    const startX = Math.floor(px / TILE_WIDTH);
    const startY = Math.floor(py / TILE_HEIGHT);
    if (this.isWalkable(startX, startY)) return { x: startX, y: startY };

    const maxRadius = Math.max(this.mapCols, this.mapRows);
    for (let r = 1; r <= maxRadius; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = startX + dx;
          const y = startY + dy;
          if (this.isWalkable(x, y)) return { x, y };
        }
      }
    }

    return { x: startX, y: startY };
  }

  private removeDeadUnits(): void {
    for (const u of this.units) {
      if (u.hp <= 0) u.rect.destroy();
    }
    this.units = this.units.filter((u) => u.hp > 0);
  }

  private spawnUnit(start: Point, kind: UnitKind): void {
    const isEnemy = kind === 'enemy';
    const rect = this.add.rectangle(
      (start.x + 0.5) * TILE_WIDTH,
      (start.y + 0.5) * TILE_HEIGHT,
      TILE_WIDTH - 6,
      TILE_HEIGHT - 6,
      isEnemy ? enemyConfig.color : playerConfig.color,
    );
    rect.setOrigin(0.5);
    rect.setStrokeStyle(2, 0xffffff);
    this.units.push({
      id: this.units.length,
      kind,
      x: (start.x + 0.5) * TILE_WIDTH,
      y: (start.y + 0.5) * TILE_HEIGHT,
      vx: 0,
      vy: 0,
      goal: null,
      hp: playerConfig.hp,
      fireCooldown: 0,
      aiTimer: 0,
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
        if (u.selected && u.kind === 'player') {
          u.goal = { x: tileX, y: tileY };
        }
      }
      return;
    }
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
      const hit = this.findUnitAt(pointer.worldX, pointer.worldY);
      if (hit && hit.kind === 'player') {
        if (!additive) this.clearSelection();
        this.setSelected(hit, true);
      } else if (!additive) {
        this.clearSelection();
      }
    } else {
      const x1 = Math.min(this.dragStart.x, pointer.worldX);
      const y1 = Math.min(this.dragStart.y, pointer.worldY);
      const x2 = Math.max(this.dragStart.x, pointer.worldX);
      const y2 = Math.max(this.dragStart.y, pointer.worldY);
      if (!additive) this.clearSelection();
      for (const u of this.units) {
        if (u.kind !== 'player') continue;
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
    if (u.kind === 'enemy') {
      u.rect.setFillStyle(enemyConfig.color, 1);
      u.rect.setStrokeStyle(2, 0xffffff);
      return;
    }
    if (value) {
      u.rect.setFillStyle(0x1a3d1a, 0.6);
      u.rect.setStrokeStyle(3, 0x00ff00);
    } else {
      u.rect.setFillStyle(playerConfig.color, 1);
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
