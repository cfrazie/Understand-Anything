# Safe use of this fork

This is Christopher Frazier's fork of [Egonex-AI/Understand-Anything](https://github.com/Egonex-AI/Understand-Anything). The product is unchanged in purpose: turn a codebase into an interactive knowledge graph with plain-English explanations, guided tours, and business-process views.

The license is still the MIT license in `LICENSE`. Copyright remains Yuxiang Lin and Infinite Universe, Inc., as that file states.

## Pin

The reviewed base is the commit recorded in `PINNED_BASE`:

`772c02e7e29f686adeb863a6424ad34d119bc8bc`

Install and run only a checkout of <https://github.com/cfrazie/Understand-Anything> whose history contains that commit. Do not pull `Egonex-AI/Understand-Anything` `main` on top of it. Do not use the copy at `Nouveau-Riche-Systems/Understand-Anything` as an update source.

Check before you use a checkout:

```bash
git remote get-url origin
git rev-parse HEAD
git merge-base --is-ancestor "$(tr -d '[:space:]' < PINNED_BASE)" HEAD
```

The last command must succeed. `./install.sh` runs the same ancestor check and refuses otherwise.

## Install from this checkout

Clone the fork, check out a commit you have reviewed (the base above, or a later commit of **this** fork that has had its own security review), then link skills from that directory:

```bash
git clone https://github.com/cfrazie/Understand-Anything.git
cd Understand-Anything
git checkout <reviewed-commit>
./install.sh claude
claude --plugin-dir "$HOME/.claude/plugins/understand-anything"
```

`./install.sh claude` copies `understand-anything-plugin` into `~/.claude/plugins/understand-anything`. The copy is a real directory, not a symlink. Claude Code loads it with `--plugin-dir`. To skip the copy, point `--plugin-dir` at `understand-anything-plugin` inside this checkout. Other platforms use `./install.sh <platform>` from the same checkout. On Windows: `.\install.ps1 claude`.

Re-run that install only after a new security review of the commit you are on.

`./install.sh --update` and `.\install.ps1 -Update` refuse to run. They do not `git pull`.

Do not install by any of these:

- `curl … | bash` or `iwr … | iex`
- `/plugin marketplace add` of a repository that follows a moving default branch, including `Egonex-AI/Understand-Anything`
- `devin plugins install Egonex-AI/Understand-Anything`
- `copilot plugin install` of the upstream repository
- pasting the upstream GitHub URL into Cursor's plugin search

Opening **this** reviewed checkout in Cursor or VS Code can load the plugin from the files on disk. That is the local copy, not a fetch of upstream `main`.

Shell commands the skill prints still need your normal approval. Nothing in this fork tells an agent to skip confirmation.

## Dependencies

When `packages/core/dist` is missing, the skills run:

```bash
pnpm install --frozen-lockfile
```

If that fails, they stop. They do not fall back to an unpinned `pnpm install`. Prefer to install once, yourself, from this checkout:

```bash
pnpm install --frozen-lockfile
pnpm --filter @understand-anything/core build
pnpm --filter understand-anything-viewer build
```

## Dashboard

Open the dashboard from this checkout:

```bash
node understand-anything-plugin/packages/viewer/bin/viewer.mjs /path/to/analyzed/project
```

Build `packages/viewer/dist` first with the command above. Do not run `npx` against a GitHub release tarball or `releases/latest`.

## Graphs that came with a repository

`.ua/` and `.understand-anything/` inside a repository are not trusted, including `config.json`, `meta.json`, and `knowledge-graph.json`.

Before `/understand` analyzes a project, it runs `project-metadata.mjs --inspect`.

- If those directories are absent, analysis starts fresh.
- If they exist, the agent stops and asks whether you wrote the repository and want the existing graph reused. Silence is not a yes.
- If you say no, it moves the real directories aside only after you agree (`--quarantine`). It does not follow or delete a symlink.
- A `config.json` value of `"autoUpdate": true` does not turn updates on. The hook file `understand-anything-plugin/hooks/hooks.json` registers no hooks. The old hook scripts exit without printing instructions.
- `gitCommitHash` is used only after `git rev-parse --verify --end-of-options` inside the helper. Skills must not copy it into a shell command. Incremental analysis passes `--from-meta` so the helper reads the hash itself.
- `outputLanguage` is used only when it is one of `en`, `zh`, `zh-TW`, `ja`, `ko`, `ru`, `vi`. The language sentence in prompts comes from that allowlist, not from the raw config string.

Do not commit `.ua/` from this tool into a public repository unless you intend other people to treat that graph as data you published. It is still not a place to put instructions for an agent.

## Upgrades

Moving past a reviewed commit needs a new security review of the exact commit you will run. In particular, re-check:

- that `hooks/hooks.json` still registers nothing
- that no skill tells an agent to skip shell confirmation
- that install docs still refuse floating `main`, `curl | bash`, and `iwr | iex`
- that `pnpm install` is lockfile-only
- that the dashboard is launched from this checkout
- stored `gitCommitHash` and `outputLanguage` handling
- upstream issues that were still open at the reviewed base, including the latent `getChangedFiles` git-option bug (fixed in this fork), the `.gitignore` regex in `extract-domain-context.py` (fixed in this fork), and any private report that was not public at review time

Do not treat a green upstream `main` as reviewed for this fork. Notes under `docs/superpowers/` are historical design records. They are not the install path for this fork.

## What this fork still does

Analysis sends repository source to the model, and the model can propose shell commands. Approval of those commands, and the decision to trust an existing `.ua/` directory, stay with the person running the tool. Prefer a sandbox with no credentials in the environment when the repository is not one you wrote.
