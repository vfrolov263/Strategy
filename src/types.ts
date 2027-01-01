import Phaser from 'phaser';

export const TILE_WIDTH = 32;
export const TILE_HEIGHT = 32;
export const MAP_COLS = 32;
export const MAP_ROWS = 24;

export const WALKABLE = 0;
export const BLOCKED = 1;

export type Grid = number[][];

export interface Point {
  x: number;
  y: number;
}

export interface Vec2 {
  x: number;
  y: number;
}

export type UnitKind = 'player' | 'enemy';

export interface CombatConfig {
  damage: number;
  hitRadius: number;
  accuracy: number;
  aimErrorDegrees: number;
  fireIntervalMin: number;
  fireIntervalMax: number;
}

export interface Unit {
  id: number;
  kind: UnitKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  goal: Point | null;
  hp: number;
  fireCooldown: number;
  aiTimer: number;
  rect: Phaser.GameObjects.Rectangle;
  selected: boolean;
}

export type FlowField = {
  goals: string;
  version: number;
  cost: Float64Array;
  vectorX: Float64Array;
  vectorY: Float64Array;
  cols: number;
  rows: number;
  reachable: boolean;
};