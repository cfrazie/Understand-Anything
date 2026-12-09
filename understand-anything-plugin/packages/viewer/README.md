# understand-anything-viewer

Standalone read-only viewer for [Understand-Anything](https://github.com/Egonex-AI/Understand-Anything) knowledge graphs. Opens the full interactive dashboard for a graph that was already generated with `/understand` — no Claude Code, no LLM, no API key. Only Node.js (>= 18) is required.

## Usage

Run the viewer from this reviewed checkout. Do not `npx` a release tarball:

```bash
node understand-anything-plugin/packages/viewer/bin/viewer.mjs /path/to/analyzed/project
```

Build `dist/` first with `pnpm install --frozen-lockfile` and `pnpm --filter understand-anything-viewer build` from the checkout. See `SAFE-USE.md`.

The project directory (default: current directory) must contain a data directory — `.ua/` or legacy `.understand-anything/` — with a `knowledge-graph.json`. The terminal prints a tokenized URL (`http://127.0.0.1:<port>/?token=…`) and opens it in your browser.

Options: `--port <n>` (default 5173, auto-increments if taken), `--no-open`.

Everything is served read-only from local disk, bound to `127.0.0.1`, and gated behind a one-time access token — no data leaves your machine.

## Building the viewer

```bash
pnpm install --frozen-lockfile
pnpm --filter understand-anything-viewer build
```

This fork does not publish a release tarball. Serve `bin/viewer.mjs` from the checkout.
