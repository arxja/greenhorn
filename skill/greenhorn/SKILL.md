---
name: greenhorn
description: "Evaluate project documentation with an isolated AI agent. Use when running Greenhorn, configuring a verified goal, interpreting traces and reports, or replaying a prior run."
---

Greenhorn measures whether project documentation lets an AI agent reach an independently verified goal in a sandbox.

## When to Use This Skill

- The user asks to test, evaluate, or diagnose project documentation.
- A goal must be attempted in a clean sandbox and checked by a verification command.
- A completed JSONL trace or existing findings need report generation or replay.
- The user needs to configure Greenhorn credentials, limits, sandbox access, or network policy.

## Core Workflow

1. Confirm four required inputs: a goal, the documentation path, an independent verification command, and a source directory.
2. Prepare credentials: set `GEMINI_API_KEY` (or `GOOGLE_API_KEY`) and Vercel credentials in `.env.local` or the process environment.
3. Use `pnpm start -- run --goal "..." --docs README.md --verify "..." --source . --sandbox vercel --network none` for repository source runs.
4. Add `--dry-run` first to validate resolved CLI and config values without creating a sandbox.
5. Review `--out` artifacts: `trace.jsonl`, `findings.json`, `meta.json`, `report.md`, and `report.html`; default output is `greenhorn-runs/<run-id>/`.
6. Use `pnpm start -- report <trace.jsonl>` to render reports from a trace, or `pnpm start -- replay <trace.jsonl> --json` to recompute and summarize prior results.

## Critical Gotchas

- Only the Vercel sandbox implementation is currently wired; pass `--sandbox vercel`. The generic default is Docker but execution rejects Docker unless implemented.
- The run specification requires `goal`, `docsPath`, and `verifyCommand`. `--verify` or `greenhorn.config.json` `verifyCommand` is mandatory; omitting it causes validation failure.
- Put the verification command inside the target project context. It must independently prove the goal and must not merely echo the agent's success claim.
- Start with `none` or an explicit comma-separated allowlist; `all` is the least restrictive network policy and can expose external services.
- `--source` defaults to the current directory and is copied into the sandbox, while `--docs` defaults to `./README.md` from config or source defaults.
- Vercel credentials are resolved from process environment, `.env.local`, or `VERCEL_OIDC_TOKEN`. Access credentials must be either OIDC or `VERCEL_TOKEN` plus `VERCEL_TEAM_ID` and `VERCEL_PROJECT_ID` together.
- Process environment values override `.env.local`. CLI options override `greenhorn.config.json`, which overrides built-in limits.
- Friction analysis uses the selected Gemini model too; use `--skip-analysis` for deterministic rule-signal findings only.
