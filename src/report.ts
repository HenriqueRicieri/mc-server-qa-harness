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

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderLoadChartSvg(samples: LoadSample[]): string {
  const width = 520;
  const height = 186;
  const padL = 40;
  const padR = 16;
  const padT = 22;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxMspt = Math.max(20, ...samples.map((s) => s.msptMax5s ?? s.msptAvg5s ?? 0));
  const yMax = Math.ceil(maxMspt / 20) * 20;

  const grid: string[] = [];
  for (let step = 0; step <= 4; step++) {
    const val = Math.round((yMax * step) / 4);
    const y = padT + plotH - (plotH * step) / 4;
    grid.push(
      `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="#E4E2DA" stroke-width="1" />` +
      `<text x="${padL - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="#787882" font-family="Segoe UI, -apple-system, sans-serif" font-size="10.5">${val}ms</text>`,
    );
  }

  // 50ms tick budget reference line (20 TPS ceiling)
  if (50 <= yMax) {
    const y50 = padT + plotH - (plotH * 50) / yMax;
    grid.push(
      `<line x1="${padL}" y1="${y50.toFixed(1)}" x2="${width - padR}" y2="${y50.toFixed(1)}" stroke="#C43B2E" stroke-width="1" stroke-dasharray="4 3" opacity="0.7" />` +
      `<text x="${width - padR - 2}" y="${(y50 - 4).toFixed(1)}" text-anchor="end" fill="#B82E24" font-family="Segoe UI, -apple-system, sans-serif" font-size="9.5" font-weight="600">50 ms tick budget</text>`,
    );
  }

  const n = Math.max(1, samples.length);
  const slotW = plotW / n;
  const barW = Math.min(20, Math.max(10, slotW * 0.24));
  const baseY = padT + plotH;

  const bars: string[] = [];
  samples.forEach((s, idx) => {
    const cx = padL + slotW * (idx + 0.5);
    const avg = s.msptAvg5s ?? 0;
    const max = s.msptMax5s ?? 0;
    const avgH = (avg / yMax) * plotH;
    const maxH = (max / yMax) * plotH;

    bars.push(
      `<rect x="${(cx - barW - 2).toFixed(1)}" y="${(baseY - avgH).toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(2, avgH).toFixed(1)}" fill="#2A6F4E" rx="1" />` +
      `<rect x="${(cx + 2).toFixed(1)}" y="${(baseY - maxH).toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(2, maxH).toFixed(1)}" fill="#C97A1E" rx="1" />` +
      `<text x="${(cx + 2 + barW / 2).toFixed(1)}" y="${(baseY - maxH - 5).toFixed(1)}" text-anchor="middle" fill="#4E4E56" font-family="Segoe UI, -apple-system, sans-serif" font-size="10" font-weight="600">${max.toFixed(1)}</text>` +
      `<text x="${cx.toFixed(1)}" y="${(baseY + 15).toFixed(1)}" text-anchor="middle" fill="#4E4E56" font-family="Segoe UI, -apple-system, sans-serif" font-size="11">${s.elapsedSec}s</text>` +
      `<text x="${cx.toFixed(1)}" y="${(baseY + 28).toFixed(1)}" text-anchor="middle" fill="#1B7445" font-family="Segoe UI, -apple-system, sans-serif" font-size="9.5" font-weight="600">${s.tps1m.toFixed(1)} TPS</text>`,
    );
  });

  return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" role="img" aria-label="MSPT avg and max per sample">${grid.join("")}${bars.join("")}</svg>`;
}

export function renderCombinedHtmlReport(
  gameplay: SuiteReport,
  load: LoadTestReport,
  runLabel?: string,
): string {
  const allPassed = gameplay.failed === 0 && load.passed;
  const maxCaseMs = Math.max(1, ...gameplay.cases.map((c) => c.durationMs));
  const lastSample = load.samples[load.samples.length - 1];
  const steadyMspt = lastSample?.msptMax5s !== null && lastSample?.msptMax5s !== undefined
    ? `${lastSample.msptMax5s.toFixed(1)} ms at ${lastSample.elapsedSec}s`
    : "n/a";

  const gameplayRows = gameplay.cases
    .map((c) => {
      const pct = Math.max(3, (c.durationMs / maxCaseMs) * 100);
      return (
        "<tr>" +
        `<td><code>${escapeHtml(c.name)}</code></td>` +
        `<td class="bar-cell"><div class="bar-track"><span class="bar-fill" style="width:${pct.toFixed(1)}%"></span></div></td>` +
        `<td class="num">${c.durationMs.toLocaleString("en-US")} ms</td>` +
        `<td class="num"><span class="pill ${c.passed ? "pill-pass" : "pill-fail"}">${c.passed ? "Pass" : "Fail"}</span></td>` +
        "</tr>"
      );
    })
    .join("\n");

  const sampleRows = load.samples
    .map((s) => {
      const mspt = s.msptAvg5s !== null && s.msptMax5s !== null
        ? `${s.msptAvg5s.toFixed(1)} / ${s.msptMax5s.toFixed(1)} ms`
        : "n/a";
      return (
        "<tr>" +
        `<td>${s.elapsedSec} s</td>` +
        `<td class="num">${s.connectedBots}/${load.botCountTarget}</td>` +
        `<td class="num ${s.tps1m >= load.minTpsThreshold ? "ok" : "err"}">${s.tps1m.toFixed(2)}</td>` +
        `<td class="num muted">${s.tps5m.toFixed(2)}</td>` +
        `<td class="num">${mspt}</td>` +
        "</tr>"
      );
    })
    .join("\n");

  const runMeta = runLabel
    ? `PaperMC 1.21.4 (Docker) &middot; GitHub Actions run ${escapeHtml(runLabel)}`
    : "PaperMC 1.21.4 (Docker) &middot; Mineflayer bots + RCON telemetry";

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>mc-server-qa-harness CI Report</title>
  <style>
    :root {
      --ground: #F4F2EC;
      --sheet: #FFFFFF;
      --well: #ECEAE2;
      --line: #DCD9CE;
      --line-soft: #E9E7DF;
      --ink: #17171A;
      --ink-2: #4E4E56;
      --ink-3: #787882;
      --accent: #2A6F4E;
      --warn: #B46212;
      --ok: #1B7445;
      --ok-bg: #EBF6EF;
      --ok-bd: #B6DEC6;
      --err: #B82E24;
      --err-bg: #FCECEB;
      --err-bd: #E8B8B4;
      --sans: "Segoe UI", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
      --mono: Consolas, ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--ground);
      color: var(--ink);
      font-family: var(--sans);
      font-size: 13.5px;
      line-height: 1.45;
      font-variant-numeric: tabular-nums;
      -webkit-font-smoothing: antialiased;
    }
    .page { max-width: 1100px; margin: 0 auto; padding: 26px 24px 32px; }
    .masthead {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      gap: 16px;
      padding-bottom: 14px;
      border-bottom: 2px solid var(--ink);
      margin-bottom: 18px;
    }
    .brand-row { display: flex; align-items: center; gap: 10px; }
    .mark {
      width: 24px;
      height: 24px;
      background: var(--ink);
      color: #8CD9AE;
      display: grid;
      place-items: center;
      font-weight: 700;
      font-size: 10.5px;
      letter-spacing: 0.02em;
      border-radius: 2px;
      flex-shrink: 0;
    }
    h1 { margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.015em; }
    .meta { margin-top: 4px; font-size: 12.5px; color: var(--ink-3); }
    .gate {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      font-size: 12px;
      font-weight: 600;
      padding: 5px 11px;
      border-radius: 2px;
      border: 1px solid;
      white-space: nowrap;
    }
    .gate .dot { width: 7px; height: 7px; border-radius: 50%; }
    .gate-pass { background: var(--ok-bg); border-color: var(--ok-bd); color: var(--ok); }
    .gate-pass .dot { background: var(--ok); }
    .gate-fail { background: var(--err-bg); border-color: var(--err-bd); color: var(--err); }
    .gate-fail .dot { background: var(--err); }
    .strip {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      background: var(--sheet);
      border: 1px solid var(--line);
      border-radius: 2px;
      margin-bottom: 18px;
    }
    .metric { padding: 12px 16px; border-right: 1px solid var(--line-soft); }
    .metric:last-child { border-right: 0; }
    .metric-label { font-size: 12px; color: var(--ink-3); font-weight: 500; margin-bottom: 4px; }
    .metric-val { font-size: 21px; font-weight: 700; letter-spacing: -0.02em; }
    .metric-sub { margin-top: 3px; font-size: 11.5px; color: var(--ink-3); }
    .split { display: grid; grid-template-columns: 1.05fr 1fr; gap: 16px; align-items: start; }
    .sheet { background: var(--sheet); border: 1px solid var(--line); border-radius: 2px; }
    .sheet-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 14px;
      border-bottom: 1px solid var(--line);
      background: #FAF9F6;
    }
    .sheet-head h2 { margin: 0; font-size: 13.5px; font-weight: 600; }
    .legend { display: flex; align-items: center; gap: 12px; font-size: 11.5px; color: var(--ink-3); }
    .legend i { display: inline-block; width: 8px; height: 8px; border-radius: 1px; margin-right: 4px; vertical-align: -1px; }
    .chart-box { padding: 12px 14px 6px; border-bottom: 1px solid var(--line-soft); }
    table { width: 100%; border-collapse: collapse; }
    th, td { padding: 7px 14px; text-align: left; border-bottom: 1px solid var(--line-soft); font-size: 12.5px; }
    tbody tr:last-child td { border-bottom: 0; }
    th { background: #FAF9F6; color: var(--ink-3); font-weight: 600; font-size: 11.5px; border-bottom: 1px solid var(--line); }
    .num { text-align: right; white-space: nowrap; }
    code { font-family: var(--mono); font-size: 11.5px; color: var(--ink); }
    .ok { color: var(--ok); font-weight: 600; }
    .err { color: var(--err); font-weight: 600; }
    .muted { color: var(--ink-3); }
    .bar-cell { width: 22%; }
    .bar-track { height: 5px; background: var(--well); border-radius: 1px; overflow: hidden; }
    .bar-fill { display: block; height: 100%; background: var(--accent); }
    .pill {
      display: inline-block;
      font-size: 11px;
      font-weight: 600;
      padding: 1px 7px;
      border-radius: 2px;
      border: 1px solid;
      line-height: 1.45;
    }
    .pill-pass { background: var(--ok-bg); border-color: var(--ok-bd); color: var(--ok); }
    .pill-fail { background: var(--err-bg); border-color: var(--err-bd); color: var(--err); }
    .table-foot {
      padding: 8px 14px;
      border-top: 1px solid var(--line-soft);
      font-size: 11.5px;
      color: var(--ink-3);
      background: #FAF9F6;
    }
  </style>
</head>
<body>
  <div class="page">
    <header class="masthead">
      <div>
        <div class="brand-row">
          <span class="mark">MC</span>
          <h1>mc-server-qa-harness CI Report</h1>
        </div>
        <div class="meta">${runMeta}</div>
      </div>
      <div class="gate ${allPassed ? "gate-pass" : "gate-fail"}"><span class="dot"></span>${allPassed ? "Gate passed" : "Gate failed"}</div>
    </header>

    <section class="strip">
      <div class="metric">
        <div class="metric-label">Gameplay suite</div>
        <div class="metric-val ${gameplay.failed === 0 ? "ok" : "err"}">${gameplay.passed}/${gameplay.cases.length} passed</div>
        <div class="metric-sub">${(gameplay.durationMs / 1000).toFixed(2)} s total</div>
      </div>
      <div class="metric">
        <div class="metric-label">Simulated players</div>
        <div class="metric-val">${load.botCountConnected}/${load.botCountTarget} bots</div>
        <div class="metric-sub">${load.unexpectedDisconnects.length} disconnects</div>
      </div>
      <div class="metric">
        <div class="metric-label">Active AI entities</div>
        <div class="metric-val">${load.npcCountSpawned} villagers</div>
        <div class="metric-sub">${load.durationSec} s load window</div>
      </div>
      <div class="metric">
        <div class="metric-label">Min / avg TPS (1m)</div>
        <div class="metric-val ${load.minTpsObserved >= load.minTpsThreshold ? "ok" : "err"}">${load.minTpsObserved.toFixed(2)} / ${load.avgTpsObserved.toFixed(2)}</div>
        <div class="metric-sub">threshold &gt;= ${load.minTpsThreshold.toFixed(1)}</div>
      </div>
      <div class="metric">
        <div class="metric-label">Peak MSPT (5s max)</div>
        <div class="metric-val">${load.maxMsptObserved !== null ? `${load.maxMsptObserved.toFixed(1)} ms` : "n/a"}</div>
        <div class="metric-sub">${steadyMspt}</div>
      </div>
    </section>

    <section class="split">
      <div class="sheet">
        <div class="sheet-head">
          <h2>Gameplay regression suite</h2>
          <div class="legend">${gameplay.cases.length} checks &middot; ${(gameplay.durationMs / 1000).toFixed(2)} s</div>
        </div>
        <table>
          <thead>
            <tr>
              <th>Test case</th>
              <th>Duration</th>
              <th class="num">Time</th>
              <th class="num">Status</th>
            </tr>
          </thead>
          <tbody>${gameplayRows}</tbody>
        </table>
        <div class="table-foot">Flat stone sky arena reset at Y=80 over RCON before each run.</div>
      </div>

      <div class="sheet">
        <div class="sheet-head">
          <h2>Load &amp; tick stability</h2>
          <div class="legend">
            <span><i style="background:#2A6F4E"></i>MSPT avg</span>
            <span><i style="background:#C97A1E"></i>MSPT max</span>
          </div>
        </div>
        <div class="chart-box">${renderLoadChartSvg(load.samples)}</div>
        <table>
          <thead>
            <tr>
              <th>Elapsed</th>
              <th class="num">Bots</th>
              <th class="num">TPS 1m</th>
              <th class="num">TPS 5m</th>
              <th class="num">MSPT avg / max</th>
            </tr>
          </thead>
          <tbody>${sampleRows}</tbody>
        </table>
      </div>
    </section>
  </div>
</body>
</html>
`;
}

export function writeArtifact(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, "utf-8");
}
