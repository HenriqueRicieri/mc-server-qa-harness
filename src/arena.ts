import type { Rcon } from "rcon-client";

export const ARENA_FLOOR_Y = 80;
export const ARENA_SPAWN_Y = 81;

export interface Point3D {
  x: number;
  y: number;
  z: number;
}

export function isWithinPositionTolerance(
  actual: Point3D,
  expected: Point3D,
  horizontalTolerance = 1.5,
  verticalTolerance = 1.5,
): boolean {
  const dx = actual.x - expected.x;
  const dz = actual.z - expected.z;
  const dy = Math.abs(actual.y - expected.y);
  return Math.hypot(dx, dz) <= horizontalTolerance && dy <= verticalTolerance;
}

export async function resetTestArena(rcon: Rcon): Promise<void> {
  const commands = [
    "gamerule doDaylightCycle false",
    "gamerule doWeatherCycle false",
    "gamerule doMobSpawning false",
    "gamerule keepInventory true",
    "time set 6000",
    "weather clear",
    "kill @e[tag=qa_load_npc]",
    `fill -14 ${ARENA_FLOOR_Y} -14 14 ${ARENA_FLOOR_Y} 14 minecraft:stone`,
    `fill -14 ${ARENA_SPAWN_Y} -14 14 ${ARENA_SPAWN_Y + 6} 14 minecraft:air`,
    `fill -14 ${ARENA_SPAWN_Y} -14 14 ${ARENA_SPAWN_Y + 1} -14 minecraft:glass`,
    `fill -14 ${ARENA_SPAWN_Y} 14 14 ${ARENA_SPAWN_Y + 1} 14 minecraft:glass`,
    `fill -14 ${ARENA_SPAWN_Y} -14 -14 ${ARENA_SPAWN_Y + 1} 14 minecraft:glass`,
    `fill 14 ${ARENA_SPAWN_Y} -14 14 ${ARENA_SPAWN_Y + 1} 14 minecraft:glass`,
    `setworldspawn 0 ${ARENA_SPAWN_Y} 0`,
  ];

  for (const cmd of commands) {
    await rcon.send(cmd);
  }
}
