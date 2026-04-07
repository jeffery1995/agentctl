# @jeffery1995/agentctl

Install and run with:

```bash
npx --yes @jeffery1995/agentctl
```

## Scripts

- `npm test -- tests/smoke/cli.test.ts`
- `npm run build`
- `npm run dev`

## Current behavior

- The CLI returns exit code `1` and prints `No supported local agents found` when no supported local agents are detected.
