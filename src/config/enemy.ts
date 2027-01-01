export interface EnemyConfig {
  color: number;
  moveSpeed: number;
  detectionRange: number;
  attackRange: number;
  hitRadius: number;
  damage: number;
  fireIntervalMin: number;
  fireIntervalMax: number;
  accuracy: number;
  aimErrorDegrees: number;
  groupRadius: number;
  groupCohesion: number;
  goalUpdateInterval: number;
  separationRadius: number;
  separationStrength: number;
}

export const enemyConfig: EnemyConfig = {
  color: 0xff4d4d,
  moveSpeed: 70,
  detectionRange: 900,
  attackRange: 110,
  hitRadius: 12,
  damage: 6,
  fireIntervalMin: 0.9,
  fireIntervalMax: 2,
  accuracy: 0.8,
  aimErrorDegrees: 7,
  groupRadius: 110,
  groupCohesion: 1,
  goalUpdateInterval: 0.2,
  separationRadius: 36,
  separationStrength: 60,
};
