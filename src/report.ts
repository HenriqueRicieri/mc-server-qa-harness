import fs from "node:fs";
import path from "node:path";

export interface TestCaseResult {
  name: string;
  passed: boolean;
  durationMs: number;
  error?: string;
}

export interface SuiteReport {
  suiteName: string;
  startedUtc: string;
  durationMs: number;
  passed: number;
  failed: number;
  cases: TestCaseResult[];
}

export interface LoadSample {
  elapsedSec: number;
  connectedBots: number;
  tps1m: number;
  tps5m: number;
  msptAvg5s: number | null;
  msptMax5s: number | null;
}

export interface LoadTestReport {
  startedUtc: string;
  botCountTarget: number;
  botCountConnected: number;
  npcCountSpawned: number;
  durationSec: number;
  minTpsThreshold: number;
  minTpsObserved: number;
  avgTpsObserved: number;
  maxMsptObserved: number | null;
  unexpectedDisconnects: string[];
  passed: boolean;
  samples: LoadSample[];
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export function renderJUnitXml(report: SuiteReport): string {
  const casesXml = report.cases
    .map((c) => {
      const time = (c.durationMs / 1000).toFixed(3);
      if (c.passed) {
        return `    <testcase classname="${escapeXml(report.suiteName)}" name="${escapeXml(c.name)}" time="${time}" />`;
      }
      const msg = escapeXml(c.error ?? "Assertion failed");
      return `    <testcase classname="${escapeXml(report.suiteName)}" name="${escapeXml(c.name)}" time="${time}">\n      <failure message="${msg}">${msg}</failure>\n    </testcase>`;
    })
    .join("\n");

  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    "<testsuites>",
    `  <testsuite name="${escapeXml(report.suiteName)}" tests="${report.cases.length}" failures="${report.failed}" errors="0" time="${(report.durationMs / 1000).toFixed(3)}">`,
    casesXml,
    "  </testsuite>",
    "</testsuites>",
    "",
  ].join("\n");
}

export function renderGameplayMarkdown(report: SuiteReport): string {
  const lines = [
    `# ${report.suiteName}`,
    "",
    `- Status: \`${report.failed === 0 ? "PASSED" : "FAILED"}\``,
    `- Cases: ${report.passed} passed, ${report.failed} failed (${report.durationMs} ms)`,
    "",
    "| Test Case | Status | Duration (ms) | Notes |",
    "|---|---|---:|---|",
  ];

  for (const tc of report.cases) {
    lines.push(
      `| \`${tc.name}\` | ${tc.passed ? "PASS" : "FAIL"} | ${tc.durationMs} | ${(tc.error ?? "").replaceAll("|", "\\|")} |`,
    );
  }
  lines.push("");
  return lines.join("\n");
}

export function renderLoadMarkdown(report: LoadTestReport): string {
  const lines = [
    "# Multiplayer Load & TPS Stability Report",
    "",
    `- Gate status: \`${report.passed ? "PASSED" : "FAILED"}\``,
    `- Simulated players: ${report.botCountConnected}/${report.botCountTarget} connected`,
    `- Active AI entities spawned: ${report.npcCountSpawned}`,
    `- Min TPS (1m): ${report.minTpsObserved.toFixed(2)} (threshold: >= ${report.minTpsThreshold.toFixed(2)})`,
    `- Avg TPS (1m): ${report.avgTpsObserved.toFixed(2)}`,
    `- Peak MSPT (5s max): ${report.maxMsptObserved !== null ? `${report.maxMsptObserved.toFixed(2)} ms` : "n/a"}`,
    `- Unexpected disconnects: ${report.unexpectedDisconnects.length}`,
    "",
    "| Elapsed (s) | Bots | TPS (1m) | TPS (5m) | MSPT avg/max (ms) |",
    "|---:|---:|---:|---:|---|",
  ];

  for (const s of report.samples) {
    const msptText = s.msptAvg5s !== null && s.msptMax5s !== null
      ? `${s.msptAvg5s.toFixed(2)} / ${s.msptMax5s.toFixed(2)}`
      : "n/a";
    lines.push(`| ${s.elapsedSec} | ${s.connectedBots} | ${s.tps1m.toFixed(2)} | ${s.tps5m.toFixed(2)} | ${msptText} |`);
  }

  lines.push("");
  return lines.join("\n");
}

export function writeArtifact(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, "utf-8");
}
