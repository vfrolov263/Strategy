import type { CombatConfig } from '../types';

export interface PlayerConfig extends CombatConfig {
  color: number;
  moveSpeed: number;
  hp: number;
  detectionRange: number;
  attackRange: number;
  separationRadius: number;
  separationStrength: number;
}

export const playerConfig: PlayerConfig = {
  color: 0x4da3ff,
  moveSpeed: 120,
  hp: 30,
  detectionRange: 900,
  attackRange: 110,
  hitRadius: 12,
  damage: 6,
  fireIntervalMin: 0.9,
  fireIntervalMax: 2,
  accuracy: 0.8,
  aimErrorDegrees: 7,
  separationRadius: 28,
  separationStrength: 60,
};