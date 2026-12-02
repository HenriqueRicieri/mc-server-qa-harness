import assert from "node:assert/strict";
import path from "node:path";
import { Vec3 } from "vec3";
import { ARENA_FLOOR_Y, ARENA_SPAWN_Y, isWithinPositionTolerance, resetTestArena } from "./arena.js";
import { spawnBot, waitForAsyncCondition, waitForCondition, type ManagedBot } from "./bots.js";
import { connectRconWithRetry, loadServerConfig, parsePaperTps, sleep, stripFormattingCodes } from "./rcon.js";
import {
  renderGameplayMarkdown,
  renderJUnitXml,
  writeArtifact,
  type SuiteReport,
  type TestCaseResult,
} from "./report.js";

async function runCase(name: string, fn: () => Promise<void>): Promise<TestCaseResult> {
  const start = Date.now();
  try {
    await fn();
    const durationMs = Date.now() - start;
    console.log(`[PASS] ${name} (${durationMs} ms)`);
    return { name, passed: true, durationMs };
  } catch (err) {
    const durationMs = Date.now() - start;
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[FAIL] ${name} (${durationMs} ms): ${message}`);
    return { name, passed: false, durationMs, error: message };
  }
}

async function main(): Promise<void> {
  const cfg = loadServerConfig();
  const faultInject = (process.env.FAULT_INJECT ?? "").trim().toLowerCase();
  const startedUtc = new Date().toISOString();
  const suiteStart = Date.now();
  const cases: TestCaseResult[] = [];
  const rcon = await connectRconWithRetry(cfg);
  const bots: ManagedBot[] = [];

  try {
    if (faultInject === "permission") {
      cases.push(
        await runCase("fault-injection-permission-regression", async () => {
          await resetTestArena(rcon);
          const beta = await spawnBot(cfg, "qa_beta");
          bots.push(beta);
          try {
            await rcon.send("op qa_beta");
            await rcon.send("gamemode survival qa_beta");
            await waitForCondition(() => beta.bot.game.gameMode === "survival", "qa_beta set to survival");

            beta.bot.chat("/gamemode creative");
            await sleep(1000);
            assert.equal(
              beta.bot.game.gameMode,
              "survival",
              `Injected permission fault caught: unprivileged player switched to ${beta.bot.game.gameMode}`,
            );
          } finally {
            await rcon.send("deop qa_beta").catch(() => {});
          }
        }),
      );
    } else {
      cases.push(
        await runCase("arena-reset-and-rcon-health", async () => {
          await resetTestArena(rcon);
          const tps = parsePaperTps(await rcon.send("tps"));
          assert.ok(tps.tps1m >= 15.0, `Expected healthy baseline TPS >= 15.0, got ${tps.tps1m}`);
        }),
      );

      let alpha!: ManagedBot;
      let beta!: ManagedBot;

      cases.push(
        await runCase("multiplayer-bot-join-and-roster-sync", async () => {
          alpha = await spawnBot(cfg, "qa_alpha");
          bots.push(alpha);
          await sleep(300);
          beta = await spawnBot(cfg, "qa_beta");
          bots.push(beta);

          await rcon.send(`tp qa_alpha 0 ${ARENA_SPAWN_Y} 0`);
          await rcon.send(`tp qa_beta 4 ${ARENA_SPAWN_Y} 0`);

          await waitForCondition(
            () => Math.abs(alpha.bot.entity.position.y - ARENA_SPAWN_Y) < 2,
            "qa_alpha positioned on test arena floor",
          );

          const listOutput = stripFormattingCodes(await rcon.send("list"));
          assert.ok(listOutput.includes("qa_alpha"), `Roster missing qa_alpha: ${listOutput}`);
          assert.ok(listOutput.includes("qa_beta"), `Roster missing qa_beta: ${listOutput}`);
        }),
      );

      cases.push(
        await runCase("multiplayer-chat-broadcast", async () => {
          const token = `qa-ping-${Date.now()}`;
          let received = false;

          const onChat = (username: string, message: string) => {
            if (username === "qa_alpha" && message.includes(token)) {
              received = true;
            }
          };

          beta.bot.on("chat", onChat);
          try {
            alpha.bot.chat(token);
            await waitForCondition(() => received, `qa_beta receives chat token '${token}'`);
          } finally {
            beta.bot.off("chat", onChat);
          }
        }),
      );

      cases.push(
        await runCase("block-placement-sync-and-digging", async () => {
          await rcon.send("clear qa_alpha");
          await rcon.send("gamemode survival qa_alpha");
          await rcon.send("give qa_alpha minecraft:oak_planks 4");

          await waitForCondition(
            () => alpha.bot.inventory.items().some((i) => i.name === "oak_planks"),
            "qa_alpha receives oak_planks in inventory",
          );

          const planks = alpha.bot.inventory.items().find((i) => i.name === "oak_planks")!;
          await alpha.bot.equip(planks, "hand");

          const baseBlock = alpha.bot.blockAt(new Vec3(1, ARENA_FLOOR_Y, 0));
          assert.ok(baseBlock && baseBlock.name === "stone", `Expected arena stone at (1,${ARENA_FLOOR_Y},0)`);

          await alpha.bot.placeBlock(baseBlock, new Vec3(0, 1, 0));

          const targetPos = new Vec3(1, ARENA_SPAWN_Y, 0);
          await waitForCondition(
            () => beta.bot.blockAt(targetPos)?.name === "oak_planks",
            "qa_beta sees placed oak_planks synced from server",
          );

          const placedBlock = alpha.bot.blockAt(targetPos)!;
          await alpha.bot.dig(placedBlock);

          await waitForCondition(
            () => beta.bot.blockAt(targetPos)?.name === "air",
            "qa_beta sees dug block return to air",
          );
        }),
      );

      cases.push(
        await runCase("inventory-persistence-across-teleport", async () => {
          await rcon.send("clear qa_alpha");
          await rcon.send("give qa_alpha minecraft:iron_ingot 12");

          await waitForCondition(
            () => alpha.bot.inventory.count(alpha.bot.registry.itemsByName.iron_ingot.id, null) === 12,
            "qa_alpha inventory shows 12 iron_ingot",
          );

          await rcon.send(`tp qa_alpha -8 ${ARENA_SPAWN_Y} -8`);
          await waitForCondition(
            () => alpha.bot.entity.position.x < -5 && alpha.bot.entity.position.z < -5,
            "qa_alpha arrived at teleport destination",
          );

          const remaining = alpha.bot.inventory.count(alpha.bot.registry.itemsByName.iron_ingot.id, null);
          assert.equal(remaining, 12, `Expected 12 iron_ingot after teleport, found ${remaining}`);
        }),
      );

      cases.push(
        await runCase("reconnect-persists-position-and-inventory", async () => {
          const target = { x: 6, y: ARENA_SPAWN_Y, z: -6 };
          await rcon.send("clear qa_alpha");
          await rcon.send("give qa_alpha minecraft:emerald 7");
          await rcon.send(`tp qa_alpha ${target.x} ${target.y} ${target.z}`);

          await waitForCondition(
            () =>
              alpha.bot.inventory.count(alpha.bot.registry.itemsByName.emerald.id, null) === 7 &&
              isWithinPositionTolerance(alpha.bot.entity.position, target),
            "qa_alpha holds 7 emeralds at reconnect checkpoint",
          );

          const alphaIdx = bots.indexOf(alpha);
          await alpha.disconnect();
          await waitForAsyncCondition(
            async () => !stripFormattingCodes(await rcon.send("list")).includes("qa_alpha"),
            "qa_alpha removed from server roster after disconnect",
          );

          alpha = await spawnBot(cfg, "qa_alpha");
          if (alphaIdx >= 0) {
            bots[alphaIdx] = alpha;
          } else {
            bots.push(alpha);
          }

          await waitForCondition(
            () => alpha.bot.inventory.count(alpha.bot.registry.itemsByName.emerald.id, null) === 7,
            "qa_alpha inventory restored to 7 emeralds after reconnect",
          );

          const restoredPos = alpha.bot.entity.position;
          assert.ok(
            isWithinPositionTolerance(restoredPos, target),
            `Expected qa_alpha near (${target.x}, ${target.y}, ${target.z}) after reconnect, got (${restoredPos.x.toFixed(2)}, ${restoredPos.y.toFixed(2)}, ${restoredPos.z.toFixed(2)})`,
          );
        }),
      );

      cases.push(
        await runCase("permission-boundary-blocks-unprivileged-gamemode", async () => {
          await rcon.send("deop qa_beta");
          await rcon.send("gamemode survival qa_beta");
          await waitForCondition(() => beta.bot.game.gameMode === "survival", "qa_beta set to survival");

          beta.bot.chat("/gamemode creative");
          await sleep(800);
          assert.equal(
            beta.bot.game.gameMode,
            "survival",
            `Unprivileged player should remain in survival, got ${beta.bot.game.gameMode}`,
          );
        }),
      );
    }
  } finally {
    for (const b of bots) {
      await b.disconnect();
    }
    rcon.end();
  }

  const passed = cases.filter((c) => c.passed).length;
  const failed = cases.length - passed;
  const report: SuiteReport = {
    suiteName: "MinecraftServer.GameplayRegression",
    startedUtc,
    durationMs: Date.now() - suiteStart,
    passed,
    failed,
    cases,
  };

  const outDir = path.resolve(process.env.REPORT_DIR ?? "reports");
  writeArtifact(path.join(outDir, "gameplay-report.json"), JSON.stringify(report, null, 2));
  writeArtifact(path.join(outDir, "gameplay-report.md"), renderGameplayMarkdown(report));
  writeArtifact(path.join(outDir, "gameplay-junit.xml"), renderJUnitXml(report));

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("[FATAL]", err);
  process.exitCode = 1;
});
