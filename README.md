# mc-server-qa-harness

[![Minecraft Server QA CI](https://github.com/HenriqueRicieri/mc-server-qa-harness/actions/workflows/ci.yml/badge.svg)](https://github.com/HenriqueRicieri/mc-server-qa-harness/actions/workflows/ci.yml)

Automated gameplay regression and multi-bot load testing against a live PaperMC 1.21.4 server running in Docker.

## What this repo tests

Running gameplay checks by hand on a multiplayer block-game server gets slow once you need two accounts to verify chunk sync, chat delivery, or server tick health under entity load. This harness spins up a disposable PaperMC server in Docker, resets a flat sky arena over RCON, connects simulated players with Mineflayer, and fails the build if gameplay behavior or server TPS regresses.

The gameplay suite (`src/gameplay.suite.ts`) covers six deterministic checks:

- Resetting the test arena at `Y=80` via RCON and checking baseline server TPS.
- Joining two simulated players (`qa_alpha` and `qa_beta`) and confirming both appear in the server roster.
- Sending chat from one bot and waiting for the second bot to receive the exact payload.
- Placing oak planks with `qa_alpha`, verifying `qa_beta` receives the synced block update, then breaking it back to air.
- Giving items over RCON, teleporting the player across the arena, and verifying inventory persistence.
- Attempting `/gamemode creative` from a de-opped player and confirming the server keeps the player in survival mode.

The load test (`src/load.test.ts`) spawns `BOT_COUNT` simulated players (default 8) alongside `ENTITY_COUNT` active villagers (default 40) inside the fenced arena, keeps the bots sprinting, rotating, and jumping, and samples Paper's `/tps` and `/mspt` over RCON every 5 seconds. The job fails if any bot disconnects unexpectedly or if 1-minute TPS drops below `MIN_TPS` (default 17.5).

## Sample CI output

Rendered from live GitHub Actions run `#46925404892` artifacts (`gameplay-report.json` and `load-report.json`):

![PaperMC 1.21.4 Live CI Run Report](docs/images/ci-run-summary.png)

## Running locally

Requirements: Docker (with Compose) and Node.js 22+.

```bash
npm ci
npm run typecheck
npm run test:unit
```

To run the live server suites against Docker:

```bash
docker compose up -d --wait
npm run test:gameplay
npm run test:load
docker compose down -v
```

Reports land in `reports/` as JSON, Markdown, and JUnit XML. You can tune load parameters with environment variables:

```bash
BOT_COUNT=12 ENTITY_COUNT=60 LOAD_DURATION_SEC=40 MIN_TPS=18.0 npm run test:load
```

## Design notes

Paper throttles rapid logins from a single IP (`connection-throttle: 4000` in `bukkit.yml`), which kicks bots 2 through N when they connect from localhost in CI. The compose file copies `server-config/bukkit.yml` into `/data` with `connection-throttle: 0` before the server boots, and sets `ONLINE_MODE=FALSE` plus `ENFORCE_SECURE_PROFILE=FALSE` so offline test bots can send chat without signed-session kicks.

Instead of relying on terrain height from world generation, `src/arena.ts` builds a fenced stone platform at `Y=80` via `/fill` before each run. That keeps block and spawn coordinates identical across server versions and fresh worlds.

## CI pipeline

`.github/workflows/ci.yml` runs on every push, pull request, weekday morning schedule, and manual dispatch:

1. Typechecks the TypeScript harness and runs offline unit tests for the Paper `/tps` and `/mspt` parsers and report renderers.
2. Starts PaperMC 1.21.4 via `docker compose up -d --wait`, runs the gameplay suite and the multi-bot load test, publishes both Markdown summaries into `$GITHUB_STEP_SUMMARY`, copies `/data/logs/latest.log` out of the container for failure triage, uploads all reports as workflow artifacts, and tears the container down.

## License

MIT. See [LICENSE](LICENSE).
