# @jeffery1995/agentctl

Install and run with:

```bash
npx --yes @jeffery1995/agentctl
```

`agentctl` is an interactive CLI for local Claude and Codex config management. It currently supports native plugin toggles plus tool-managed overlay state for skills and prompts.

## Support level

- Plugins: full support
- Skills: tool-managed overlay
- Prompts: conservative support

## Test helpers

- `AGENTCTL_HOME` overrides the discovered agent home for local smoke tests
- `AGENTCTL_STATE_ROOT` overrides the state/snapshot directory for isolated runs

## Scripts

- `npm test -- tests/smoke/cli.test.ts`
- `npm run build`
- `npm run dev`

## Current behavior

- The CLI opens an interactive picker when local Claude and/or Codex installs are found.
- The CLI returns exit code `1` and prints `No supported local agents found` when no supported local agents are detected.
