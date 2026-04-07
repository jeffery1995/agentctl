# agentctl

`agentctl` is an interactive CLI for managing local Claude and Codex configuration without hand-editing multiple config files.

It is built for the narrow but common workflow of temporarily turning things on or off, previewing what will change, applying the change safely, and reverting it later.

## Why

Local agent setups tend to spread across multiple files and directories:

- Claude plugins live in `~/.claude/settings.json` and `~/.claude/settings.local.json`
- Codex plugins live in `~/.codex/config.toml`
- Skills and prompts often behave more like discovered files than clean boolean toggles

That makes temporary changes annoying and risky. `agentctl` adds a thin orchestration layer on top:

- discover local Claude and Codex installs
- present a single interactive picker
- show a preview before writing
- snapshot current state before apply
- support revert through stored operation history

## Current Scope

`agentctl` is intentionally small in `v0.1.x`.

- It is a local machine tool, not a hosted control plane
- It manages config state, not installation, login, or sync
- It favors reversible changes over “smart” automation

## Support Matrix

| Surface | Status | Notes |
| --- | --- | --- |
| Claude plugins | Supported | Native-backed via `enabledPlugins` |
| Codex plugins | Supported | Native-backed via `config.toml` plugin tables |
| Claude skills | Tool-managed | Overlay-backed state for now |
| Claude prompts | Tool-managed | Overlay-backed state for now |
| Codex skills | Tool-managed | Overlay-backed state for now |
| Codex prompts | Tool-managed | Overlay-backed state for now |

## Features

- Interactive picker flow for agent selection, config kind selection, preview, and apply
- Native-backed plugin toggles for Claude and Codex
- Tool-managed overlay registry for skills and prompts
- Snapshot-aware apply and revert flow
- Operation history stored under a dedicated local state directory
- Defensive preview rendering that escapes control characters

## Install And Run

Run directly with `npx`:

```bash
npx --yes @jeffery1995/agentctl
```

Current runtime requirement:

- Node.js `>= 20`

## What The CLI Does

When supported local installs are present, `agentctl` will:

1. ask whether you want to revert the most recent operation
2. let you choose `claude` or `codex`
3. let you choose `plugin`, `skill`, or `prompt`
4. let you select one or more items to toggle
5. show pending changes and a preview
6. apply the change through the core mutation path

If no supported local installs are found, the CLI exits with:

```text
No supported local agents found
```

## Safety Model

The tool is built around reversible mutations rather than direct blind edits.

- Native-backed changes are converted into a shared `ChangeSet`
- Files are snapshotted before mutation
- Operation manifests are persisted under the state root
- Revert restores from stored snapshots and detects conflicts when files changed outside `agentctl`

This is the core contract of the project: preview, apply, and revert all share the same mutation model.

## State And Test Overrides

These environment variables are useful for isolated runs and smoke tests:

- `AGENTCTL_HOME`: override the home directory used for agent discovery
- `AGENTCTL_STATE_ROOT`: override where snapshots and operation manifests are stored

Example:

```bash
AGENTCTL_HOME=/tmp/test-home \
AGENTCTL_STATE_ROOT=/tmp/test-state \
npx --yes @jeffery1995/agentctl
```

## Development

Install dependencies:

```bash
npm install
```

Useful commands:

```bash
npm test
npm run build
npm run dev
```

## Project Structure

```text
src/
  adapters/    Claude and Codex discovery/planning
  core/        shared mutation, preview, apply, and revert logic
  overlay/     tool-managed state for skills/prompts
  state/       snapshots and operation persistence
  ui/          interactive picker and rendering helpers
tests/
  adapters/
  core/
  fixtures/
  smoke/
  ui/
```

## Status

This project is already usable for local plugin toggles and reversible state changes, but it is still early.

Current limitations:

- the picker is readline-based, not a richer fuzzy command palette yet
- tool-managed `skill` and `prompt` state is intentionally conservative
- cross-process concurrency is not fully hardened beyond the current snapshot/revert protections
- the UI is functional, but not polished

## Roadmap

Near-term work:

- improve the picker UX so it feels closer to a command palette
- make overlay-backed items more explicit in the UI
- widen apply/revert coverage beyond native-backed plugin toggles
- improve operation browsing and revert ergonomics

## Verification

Latest local verification used during development:

```bash
npm test
npm run build
env AGENTCTL_HOME=$(mktemp -d) AGENTCTL_STATE_ROOT=$(mktemp -d) node dist/cli.js
```

There is also a fixture-backed interactive smoke path exercised during development for the Codex plugin flow.

## Contributing

The project is still moving quickly, so the most useful contributions right now are:

- bug reports around real Claude/Codex config edge cases
- improvements to picker UX
- safer mutation drivers
- tighter tests around revert and conflict handling

Before opening larger changes, keep the current direction in mind:

- prefer reversible changes over clever automation
- prefer small explicit adapters over one giant abstraction
- do not let UI code write files directly
