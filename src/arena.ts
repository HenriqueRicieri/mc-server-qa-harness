import type { Rcon } from "rcon-client";

export const ARENA_FLOOR_Y = 80;
export const ARENA_SPAWN_Y = 81;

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
