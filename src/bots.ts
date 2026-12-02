import mineflayer, { type Bot } from "mineflayer";
import type { ServerConfig } from "./rcon.js";

export interface ManagedBot {
  username: string;
  bot: Bot;
  unexpectedDisconnects: string[];
  disconnect: () => Promise<void>;
}

export async function spawnBot(
  cfg: ServerConfig,
  username: string,
  timeoutMs = 30_000,
): Promise<ManagedBot> {
  const unexpectedDisconnects: string[] = [];
  let intentionalQuit = false;

  const bot = mineflayer.createBot({
    host: cfg.host,
    port: cfg.port,
    username,
    version: cfg.mcVersion,
    auth: "offline",
    hideErrors: false,
  });

  bot.on("kicked", (reason) => {
    if (!intentionalQuit) {
      unexpectedDisconnects.push(`kicked: ${typeof reason === "string" ? reason : JSON.stringify(reason)}`);
    }
  });

  bot.on("error", (err) => {
    if (!intentionalQuit) {
      unexpectedDisconnects.push(`error: ${err.message}`);
    }
  });

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      intentionalQuit = true;
      bot.end();
      reject(new Error(`Bot '${username}' did not spawn within ${timeoutMs} ms`));
    }, timeoutMs);

    bot.once("spawn", () => {
      clearTimeout(timer);
      resolve();
    });

    bot.once("kicked", (reason) => {
      clearTimeout(timer);
      reject(new Error(`Bot '${username}' kicked before spawn: ${String(reason)}`));
    });

    bot.once("error", (err) => {
      clearTimeout(timer);
      reject(new Error(`Bot '${username}' failed before spawn: ${err.message}`));
    });
  });

  return {
    username,
    bot,
    unexpectedDisconnects,
    disconnect: async () => {
      intentionalQuit = true;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 2_000);
        bot.once("end", () => {
          clearTimeout(timer);
          resolve();
        });
        bot.quit("qa-done");
      });
    },
  };
}

export async function waitForCondition(
  predicate: () => boolean,
  description: string,
  timeoutMs = 10_000,
  pollMs = 100,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) {
      return;
    }
    await new Promise((r) => setTimeout(r, pollMs));
  }
  throw new Error(`Condition timed out after ${timeoutMs} ms: ${description}`);
}

export async function waitForAsyncCondition(
  predicate: () => Promise<boolean>,
  description: string,
  timeoutMs = 10_000,
  pollMs = 150,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) {
      return;
    }
    await new Promise((r) => setTimeout(r, pollMs));
  }
  throw new Error(`Condition timed out after ${timeoutMs} ms: ${description}`);
}
