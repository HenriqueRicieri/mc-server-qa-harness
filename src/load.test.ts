import path from "node:path";
import { ARENA_SPAWN_Y, resetTestArena } from "./arena.js";
import { spawnBot, type ManagedBot } from "./bots.js";
import { connectRconWithRetry, loadServerConfig, parsePaperMspt, parsePaperTps, sleep } from "./rcon.js";
import {
  renderJUnitXml,
  renderLoadMarkdown,
  writeArtifact,
  type LoadSample,
  type LoadTestReport,
  type SuiteReport,
} from "./report.js";

async function main(): Promise<void> {
  const cfg = loadServerConfig();
  const botCount = Number(process.env.BOT_COUNT ?? "8");
  const npcCount = Number(process.env.ENTITY_COUNT ?? "40");
  const durationSec = Number(process.env.LOAD_DURATION_SEC ?? "25");
  const sampleIntervalSec = Number(process.env.SAMPLE_INTERVAL_SEC ?? "5");
  const minTpsThreshold = Number(process.env.MIN_TPS ?? "17.5");

  const startedUtc = new Date().toISOString();
  const runStart = Date.now();
  const rcon = await connectRconWithRetry(cfg);
  const bots: ManagedBot[] = [];
  const samples: LoadSample[] = [];
  const unexpectedDisconnects: string[] = [];

  try {
    await resetTestArena(rcon);

    for (let i = 0; i < botCount; i++) {
      const username = `qa_load_${String(i + 1).padStart(2, "0")}`;
      const managed = await spawnBot(cfg, username);
      bots.push(managed);
      const x = ((i % 4) - 2) * 3;
      const z = (Math.floor(i / 4) - 1) * 3;
      await rcon.send(`tp ${username} ${x} ${ARENA_SPAWN_Y} ${z}`);
      await sleep(300);
    }

    for (let i = 0; i < npcCount; i++) {
      const x = ((i % 8) - 4) * 2;
      const z = (Math.floor(i / 8) - 2) * 2;
      await rcon.send(`summon minecraft:villager ${x} ${ARENA_SPAWN_Y} ${z} {Tags:["qa_load_npc"]}`);
    }

    for (const b of bots) {
      b.bot.setControlState("forward", true);
      b.bot.setControlState("sprint", true);
    }

    const sampleSteps = Math.max(1, Math.floor(durationSec / sampleIntervalSec));
    for (let step = 1; step <= sampleSteps; step++) {
      for (let i = 0; i < bots.length; i++) {
        const bot = bots[i].bot;
        const yaw = ((step * 1.1 + i * 0.7) % (Math.PI * 2)) - Math.PI;
        await bot.look(yaw, 0, true).catch(() => {});
        bot.setControlState("jump", step % 2 === 0);
      }

      await sleep(sampleIntervalSec * 1000);

      const tps = parsePaperTps(await rcon.send("tps"));
      const mspt = parsePaperMspt(await rcon.send("mspt"));
      const connectedNow = bots.filter((b) => b.unexpectedDisconnects.length === 0).length;

      const sample: LoadSample = {
        elapsedSec: step * sampleIntervalSec,
        connectedBots: connectedNow,
        tps1m: tps.tps1m,
        tps5m: tps.tps5m,
        msptAvg5s: mspt?.avg5s ?? null,
        msptMax5s: mspt?.max5s ?? null,
      };
      samples.push(sample);
      console.log(
        `[LOAD t=${sample.elapsedSec}s] bots=${sample.connectedBots}/${botCount} tps1m=${sample.tps1m.toFixed(2)} msptMax=${sample.msptMax5s ?? "n/a"}`,
      );
    }

    for (const b of bots) {
      unexpectedDisconnects.push(...b.unexpectedDisconnects.map((msg) => `${b.username}: ${msg}`));
    }
  } finally {
    await rcon.send("kill @e[tag=qa_load_npc]").catch(() => {});
    for (const b of bots) {
      b.bot.clearControlStates();
      await b.disconnect();
    }
    rcon.end();
  }

  const tpsValues = samples.map((s) => s.tps1m);
  const minTpsObserved = tpsValues.length > 0 ? Math.min(...tpsValues) : 0;
  const avgTpsObserved = tpsValues.length > 0
    ? tpsValues.reduce((sum, v) => sum + v, 0) / tpsValues.length
    : 0;
  const msptMaxValues = samples.map((s) => s.msptMax5s).filter((v): v is number => v !== null);
  const maxMsptObserved = msptMaxValues.length > 0 ? Math.max(...msptMaxValues) : null;

  const passed =
    bots.length === botCount &&
    unexpectedDisconnects.length === 0 &&
    samples.length > 0 &&
    minTpsObserved >= minTpsThreshold;

  const report: LoadTestReport = {
    startedUtc,
    botCountTarget: botCount,
    botCountConnected: bots.length,
    npcCountSpawned: npcCount,
    durationSec,
    minTpsThreshold,
    minTpsObserved,
    avgTpsObserved,
    maxMsptObserved,
    unexpectedDisconnects,
    passed,
    samples,
  };

  const junitSuite: SuiteReport = {
    suiteName: "MinecraftServer.LoadAndStability",
    startedUtc,
    durationMs: Date.now() - runStart,
    passed: passed ? 1 : 0,
    failed: passed ? 0 : 1,
    cases: [
      {
        name: `load-${botCount}bots-${npcCount}npcs-min-tps-${minTpsThreshold}`,
        passed,
        durationMs: Date.now() - runStart,
        error: passed
          ? undefined
          : `bots=${bots.length}/${botCount}, minTps=${minTpsObserved.toFixed(2)} (min ${minTpsThreshold}), disconnects=${unexpectedDisconnects.length}`,
      },
    ],
  };

  const outDir = path.resolve(process.env.REPORT_DIR ?? "reports");
  writeArtifact(path.join(outDir, "load-report.json"), JSON.stringify(report, null, 2));
  writeArtifact(path.join(outDir, "load-report.md"), renderLoadMarkdown(report));
  writeArtifact(path.join(outDir, "load-junit.xml"), renderJUnitXml(junitSuite));

  if (!passed) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("[FATAL]", err);
  process.exitCode = 1;
});
