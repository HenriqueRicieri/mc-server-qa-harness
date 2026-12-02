import { Rcon } from "rcon-client";

export interface ServerConfig {
  host: string;
  port: number;
  rconPort: number;
  rconPassword: string;
  mcVersion: string;
}

export interface TpsSnapshot {
  tps1m: number;
  tps5m: number;
  tps15m: number;
  raw: string;
}

export interface MsptSnapshot {
  avg5s: number;
  min5s: number;
  max5s: number;
  raw: string;
}

export function loadServerConfig(): ServerConfig {
  return {
    host: process.env.MC_HOST ?? "127.0.0.1",
    port: Number(process.env.MC_PORT ?? "25565"),
    rconPort: Number(process.env.MC_RCON_PORT ?? "25575"),
    rconPassword: process.env.MC_RCON_PASSWORD ?? "qa-rcon-password",
    mcVersion: process.env.MC_VERSION ?? "1.21.4",
  };
}

export function stripFormattingCodes(input: string): string {
  return input.replace(/\u00a7[0-9a-fk-or]/gi, "").trim();
}

export function parsePaperTps(rawOutput: string): TpsSnapshot {
  const clean = stripFormattingCodes(rawOutput);
  // Paper prefixes capped 20.0 readings with '*' (e.g. "*20.0, *20.0, *20.0").
  const match = clean.match(/:\s*\*?(\d+(?:\.\d+)?)\s*,\s*\*?(\d+(?:\.\d+)?)\s*,\s*\*?(\d+(?:\.\d+)?)/);
  if (!match) {
    throw new Error(`Unable to parse /tps output: "${clean}"`);
  }

  return {
    tps1m: Number(match[1]),
    tps5m: Number(match[2]),
    tps15m: Number(match[3]),
    raw: clean,
  };
}

export function parsePaperMspt(rawOutput: string): MsptSnapshot | null {
  const clean = stripFormattingCodes(rawOutput);
  const match = clean.match(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/);
  if (!match) {
    return null;
  }

  return {
    avg5s: Number(match[1]),
    min5s: Number(match[2]),
    max5s: Number(match[3]),
    raw: clean,
  };
}

export async function connectRconWithRetry(
  cfg: ServerConfig,
  timeoutMs = 120_000,
): Promise<Rcon> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;

  while (Date.now() < deadline) {
    try {
      const rcon = await Rcon.connect({
        host: cfg.host,
        port: cfg.rconPort,
        password: cfg.rconPassword,
        timeout: 10_000,
      });
      await rcon.send("list");
      return rcon;
    } catch (err) {
      lastError = err;
      await sleep(2_000);
    }
  }

  throw new Error(`Timed out waiting for RCON at ${cfg.host}:${cfg.rconPort}: ${String(lastError)}`);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
