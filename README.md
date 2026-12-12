bv# Greenhorn

Greenhorn puts an AI agent in an isolated sandbox with project documentation and a goal, then records every step and independently verifies whether the goal was reached. It turns that trace into friction findings and Markdown/HTML reports, showing where documentation misled or blocked the agent.

>[!NOTE]
> **Status:** Under development. The CLI currently executes sandbox runs through Vercel. </br>
> This project is an **educational** and **experimental** artifact


## How It Works

1. Copies a source directory into a sandbox.
2. Gives the agent only the configured documentation and goal.
3. Records commands, file reads, model calls, retries, limits, and results.
4. Runs a separate verification command after the agent finishes.
5. Analyzes the trace for documentation friction and writes reports.

## Requirements

- Node.js and pnpm.
- A Gemini API key:
  - `GEMINI_API_KEY`, or
  - `GOOGLE_API_KEY`.
- Vercel sandbox credentials:
  - `VERCEL_OIDC_TOKEN`, or
  - `VERCEL_TOKEN`, `VERCEL_TEAM_ID`, and `VERCEL_PROJECT_ID` together.

Credentials may be exported in the shell or placed in `.env.local`. Process environment values override `.env.local`.

## Install

```sh
pnpm install
pnpm build
```

For development, run the TypeScript entry point directly:

```sh
pnpm start -- <command>
```

After building, the package also exposes `greenhorn` and `gn` executables.

## Run an Evaluation

```sh
pnpm start -- run \
  --goal "Get the example running" \
  --docs README.md \
  --verify "pnpm test" \
  --source . \
  --sandbox vercel \
  --network registry.npmjs.org,github.com \
  --max-steps 30 \
  --max-cost-usd 2
```

Use `--dry-run` to validate and print the resolved configuration without starting a sandbox:

```sh
pnpm start -- run --goal "Set up the project" --verify "pnpm test" --dry-run
```

The default source is the current directory. The default documentation path is `README.md`. The default maximum limits are 30 steps, 10 minutes, and USD 2.

### Network Policy

- `--network none` blocks external network access.
- `--network all` allows unrestricted access.
- `--network registry.npmjs.org,github.com` allows an explicit domain allowlist.

### Environment Profiles

Use `--profile node-pnpm`, `--profile node-no-pnpm`, or `--profile node-npm-only` to describe the toolchain available to the agent.

Use `--persona baseline` or `--persona minimal-node` to select the persona's default profile; an explicit `--profile` takes precedence.

## Configuration

Create `greenhorn.config.json` in the project root:

```json
{
  "docsPath": "./README.md",
  "verifyCommand": "pnpm test",
  "maxSteps": 30,
  "timeoutMs": 600000,
  "maxCostUsd": 2,
  "profile": "node-pnpm"
}
```

CLI options override config values, and config values override built-in defaults.

## Reports and Replay

A run writes a trace and reports to `greenhorn-runs/<run-id>/` by default. Use `--out <directory>` to choose another destination.

Regenerate reports from an existing trace:

```sh
pnpm start -- report path/to/trace.jsonl --out reports --format both
```

Recompute the outcome and findings from a trace:

```sh
pnpm start -- replay path/to/trace.jsonl --json
```

Use `--skip-analysis` during a run to skip LLM-based friction analysis and use deterministic rule signals instead.

## CI Mode and GitHub Actions

Run Greenhorn in CI mode to enforce success-rate thresholds and return non-zero exit codes when documentation or setup instructions fail:

```sh
pnpm start -- ci \
  --goal "Get the example running" \
  --docs README.md \
  --verify "pnpm test" \
  --threshold 1.0
```

You can also evaluate an existing recorded trace in CI:

```sh
pnpm start -- ci --trace reports/trace.jsonl --threshold 1.0
```

### GitHub Actions Integration

Create `.github/workflows/greenhorn.yml` in your repository:

```yaml
name: Greenhorn CI

on:
  push:
    branches: [main, master]
  pull_request:
    branches: [main, master]

jobs:
  greenhorn:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v2
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: pnpm
      - run: pnpm install
      - run: pnpm start -- ci --goal "Set up and test project" --docs README.md --verify "pnpm test" --threshold 1.0
        env:
          GEMINI_API_KEY: ${{ secrets.GEMINI_API_KEY }}
          VERCEL_TOKEN: ${{ secrets.VERCEL_TOKEN }}
          VERCEL_TEAM_ID: ${{ secrets.VERCEL_TEAM_ID }}
          VERCEL_PROJECT_ID: ${{ secrets.VERCEL_PROJECT_ID }}
```

## Cost Guidance

- **Model Selection:** Greenhorn uses Gemini models by default. Using Flash variants provides rapid turnaround times and low token costs (typically < $0.05 per run).
- **Cost Caps:** Use `--max-cost-usd <amount>` (e.g., `--max-cost-usd 1.00`) to prevent unexpected token expenditures during multi-step agent loops.
- **Step Limits:** Setting `--max-steps <number>` limits the maximum agent tool calls and prevents infinite exploration loops.

## Security Guidance

- **Sandbox Isolation:** Greenhorn executes untrusted project setup steps and agent commands inside isolated cloud sandboxes (Vercel Sandbox) or local Docker containers with resource limits and non-root users.
- **Network Policies:** Control outbound network access with `--network none`, `--network all`, or domain allowlists (e.g. `--network registry.npmjs.org,github.com`) to prevent unauthorized data exfiltration or external access.
- **Secret Management:** Never commit API keys or production credentials to repositories. Pass keys via environment variables (`GEMINI_API_KEY`, `VERCEL_TOKEN`, etc.) or `.env.local`.

## Output Artifacts

- `trace.jsonl`: timestamped agent and verification events.
- `findings.json`: documentation friction and infrastructure findings.
- `meta.json`: run specification, outcome, costs, model, and artifact metadata.
- `report.md`: Markdown report.
- `report.html`: static HTML report.

## Library API

The package exports run orchestration, tracing, replay, reporting, sandbox, verification, and CLI modules. Import from `greenhorn`, for example:

```ts
import { replayTrace, runVerified } from 'greenhorn'
```

## Development

```sh
pnpm lint
pnpm knip
pnpm test
pnpm typecheck
pnpm build
```

The complete repository gate is:

```sh
pnpm run ci
```
