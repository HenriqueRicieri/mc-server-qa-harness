import assert from "node:assert/strict";
import test from "node:test";
import { isWithinPositionTolerance } from "../src/arena.js";
import { parsePaperMspt, parsePaperTps, stripFormattingCodes } from "../src/rcon.js";
import { renderCombinedHtmlReport, renderGameplayMarkdown, renderJUnitXml, renderLoadMarkdown } from "../src/report.js";

test("stripFormattingCodes removes Minecraft section codes", () => {
  const input = "\u00a76TPS from last 1m, 5m, 15m: \u00a7a*20.0, \u00a7a19.8, \u00a7e19.5";
  assert.equal(stripFormattingCodes(input), "TPS from last 1m, 5m, 15m: *20.0, 19.8, 19.5");
});

test("parsePaperTps handles capped asterisk values and degraded readings", () => {
  const capped = parsePaperTps("\u00a76TPS from last 1m, 5m, 15m: \u00a7a*20.0, \u00a7a*20.0, \u00a7a*20.0");
  assert.equal(capped.tps1m, 20.0);
  assert.equal(capped.tps5m, 20.0);
  assert.equal(capped.tps15m, 20.0);

  const degraded = parsePaperTps("TPS from last 1m, 5m, 15m: 18.42, 19.10, 19.85");
  assert.equal(degraded.tps1m, 18.42);
  assert.equal(degraded.tps5m, 19.1);
  assert.equal(degraded.tps15m, 19.85);
});

test("parsePaperMspt extracts 5s avg/min/max and returns null on unknown output", () => {
  const parsed = parsePaperMspt(
    "\u00a76Server tick times (avg/min/max) from last 5s, 1m, 5m:\n\u00a7a3.4\u00a77/\u00a7a1.9\u00a77/\u00a7a11.2, 4.0/1.8/14.1",
  );
  assert.ok(parsed);
  assert.equal(parsed.avg5s, 3.4);
  assert.equal(parsed.min5s, 1.9);
  assert.equal(parsed.max5s, 11.2);

  assert.equal(parsePaperMspt("Unknown command"), null);
});

test("report renderers produce valid JUnit XML and Markdown summaries", () => {
  const xml = renderJUnitXml({
    suiteName: "Gameplay",
    startedUtc: "2026-12-02T00:00:00Z",
    durationMs: 1250,
    passed: 1,
    failed: 1,
    cases: [
      { name: "join", passed: true, durationMs: 400 },
      { name: "chat", passed: false, durationMs: 850, error: "timeout <chat>" },
    ],
  });
  assert.ok(xml.includes('failures="1"'));
  assert.ok(xml.includes("timeout &lt;chat&gt;"));

  const md = renderGameplayMarkdown({
    suiteName: "Gameplay",
    startedUtc: "2026-12-02T00:00:00Z",
    durationMs: 1250,
    passed: 1,
    failed: 0,
    cases: [{ name: "join", passed: true, durationMs: 400 }],
  });
  assert.ok(md.includes("`PASSED`"));

  const loadMd = renderLoadMarkdown({
    startedUtc: "2026-12-02T00:00:00Z",
    botCountTarget: 8,
    botCountConnected: 8,
    npcCountSpawned: 40,
    durationSec: 25,
    minTpsThreshold: 17.5,
    minTpsObserved: 19.9,
    avgTpsObserved: 20.0,
    maxMsptObserved: 12.4,
    unexpectedDisconnects: [],
    passed: true,
    samples: [{ elapsedSec: 5, connectedBots: 8, tps1m: 20.0, tps5m: 20.0, msptAvg5s: 4.1, msptMax5s: 12.4 }],
  });
  assert.ok(loadMd.includes("8/8 connected"));

  const html = renderCombinedHtmlReport(
    {
      suiteName: "Gameplay",
      startedUtc: "2026-12-02T00:00:00Z",
      durationMs: 1250,
      passed: 1,
      failed: 0,
      cases: [{ name: "join", passed: true, durationMs: 400 }],
    },
    {
      startedUtc: "2026-12-02T00:00:00Z",
      botCountTarget: 8,
      botCountConnected: 8,
      npcCountSpawned: 40,
      durationSec: 25,
      minTpsThreshold: 17.5,
      minTpsObserved: 20.0,
      avgTpsObserved: 20.0,
      maxMsptObserved: 12.4,
      unexpectedDisconnects: [],
      passed: true,
      samples: [{ elapsedSec: 5, connectedBots: 8, tps1m: 20.0, tps5m: 20.0, msptAvg5s: 4.1, msptMax5s: 12.4 }],
    },
    "#46932612084",
  );
  assert.ok(html.includes("mc-server-qa-harness CI Report"));
  assert.ok(html.includes("<svg"));
});

test("isWithinPositionTolerance validates reconnect coordinates accurately", () => {
  const expected = { x: 6, y: 81, z: -6 };
  assert.equal(isWithinPositionTolerance({ x: 6.4, y: 81.0, z: -5.5 }, expected), true);
  assert.equal(isWithinPositionTolerance({ x: 8.5, y: 81.0, z: -6.0 }, expected), false);
  assert.equal(isWithinPositionTolerance({ x: 6.0, y: 83.2, z: -6.0 }, expected), false);
});
