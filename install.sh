#!/usr/bin/env bash
# Understand-Anything installer (macOS / Linux)
#
# Usage, from a reviewed checkout of https://github.com/cfrazie/Understand-Anything:
#   ./install.sh                       Prompt for platform
#   ./install.sh <platform>            Install for <platform>
#   ./install.sh --uninstall <plat>    Remove links for <plat>
#   ./install.sh --help
#
# This fork does not support curl | bash, iwr | iex, or --update.
# See SAFE-USE.md. Upgrades need a fresh security review.

set -euo pipefail

case "${BASH_SOURCE[0]:-}" in
  ""|bash|sh|-|/dev/fd/*|/dev/stdin)
    printf '%s\n' 'Refusing to run from a pipe or a remote one-liner. Clone a reviewed commit and run ./install.sh from that checkout. See SAFE-USE.md.' >&2
    exit 1
    ;;
esac

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
REPO_DIR="$SCRIPT_DIR"
PLUGIN_LINK="$HOME/.understand-anything-plugin"

# Platform table — id|skills-target-dir|style
# style "per-skill": one symlink per skill into the target dir
# style "folder":    one symlink for the whole skills/ dir into the target,
#                    named "understand-anything"
platforms_table() {
  cat <<EOF
gemini|$HOME/.agents/skills|per-skill
codex|$HOME/.agents/skills|per-skill
opencode|$HOME/.agents/skills|per-skill
pi|$HOME/.agents/skills|per-skill
openclaw|$HOME/.openclaw/skills|folder
antigravity|$HOME/.gemini/antigravity/skills|folder
vibe|$HOME/.vibe/skills|per-skill
vscode|$HOME/.copilot/skills|per-skill
hermes|$HOME/.hermes/skills|folder
cline|$HOME/.cline/skills|folder
kimi|$HOME/.kimi-code/skills|folder
trae|$HOME/.trae/skills|per-skill
nanobot|$HOME/.nanobot/workspace/skills|per-skill
kiro|$HOME/.kiro/skills|per-skill
devin|$HOME/.agents/skills|per-skill
claude|$HOME/.claude/plugins/understand-anything|copy
EOF
}

platform_ids() { platforms_table | cut -d'|' -f1; }

resolve_platform() {
  local id="$1"
  local row
  row="$(platforms_table | awk -F'|' -v id="$id" '$1==id {print; exit}')"
  if [[ -z "$row" ]]; then
    printf 'Unknown platform: %s\n' "$id" >&2
    printf 'Supported: %s\n' "$(platform_ids | tr '\n' ' ')" >&2
    exit 1
  fi
  printf '%s\n' "$row"
}

prompt_platform() {
  local ids=()
  while IFS= read -r id; do ids+=("$id"); done < <(platform_ids)

  printf 'Which platform are you installing for?\n' >&2
  local i=1
  for id in "${ids[@]}"; do
    printf '  %d) %s\n' "$i" "$id" >&2
    i=$((i+1))
  done
  printf 'Choose [1-%d]: ' "${#ids[@]}" >&2

  local choice=""
  if { exec 3</dev/tty; } 2>/dev/null; then
    read -r choice <&3 || true
    exec 3<&-
  else
    read -r choice || true
  fi
  if [[ -z "$choice" ]]; then
    printf '\nNo input received. Pass the platform as an argument instead, e.g.:\n' >&2
    printf '  install.sh codex\n' >&2
    exit 1
  fi
  if ! [[ "$choice" =~ ^[0-9]+$ ]] || (( choice < 1 || choice > ${#ids[@]} )); then
    printf 'Invalid choice: %s\n' "$choice" >&2
    exit 1
  fi
  printf '%s\n' "${ids[$((choice-1))]}"
}

require_reviewed_checkout() {
  local pin_file="$REPO_DIR/PINNED_BASE"
  if [[ ! -f "$pin_file" ]]; then
    printf 'Missing %s. Refusing to install.\n' "$pin_file" >&2
    exit 1
  fi
  local pin
  pin=$(tr -d '[:space:]' < "$pin_file")
  if ! git -C "$REPO_DIR" cat-file -e "${pin}^{commit}" 2>/dev/null; then
    printf 'Reviewed base %s is not in this checkout. Refusing to install.\n' "$pin" >&2
    exit 1
  fi
  if ! git -C "$REPO_DIR" merge-base --is-ancestor "$pin" HEAD; then
    printf 'HEAD is not a descendant of reviewed base %s. Refusing to install.\n' "$pin" >&2
    exit 1
  fi
  printf '→ Using reviewed checkout %s (base %s)\n' "$(git -C "$REPO_DIR" rev-parse --short HEAD)" "$pin"
}

skills_root() { printf '%s\n' "$REPO_DIR/understand-anything-plugin/skills"; }

list_skills() {
  local root
  root="$(skills_root)"
  if [[ ! -d "$root" ]]; then
    printf 'Skills directory not found: %s\n' "$root" >&2
    exit 1
  fi
  local d
  for d in "$root"/*/; do
    [[ -d "$d" ]] || continue
    basename "$d"
  done
}

link_skills() {
  local target="$1" style="$2"
  local root
  root="$(skills_root)"
  mkdir -p "$target"
  case "$style" in
    per-skill)
      local skill
      while IFS= read -r skill; do
        ln -sfn "$root/$skill" "$target/$skill"
        printf '  ✓ %s → %s\n' "$target/$skill" "$root/$skill"
      done < <(list_skills)
      ;;
    folder)
      ln -sfn "$root" "$target/understand-anything"
      printf '  ✓ %s → %s\n' "$target/understand-anything" "$root"
      ;;
    *)
      printf 'Unknown style: %s\n' "$style" >&2
      exit 1
      ;;
  esac
}

unlink_skills() {
  local target="$1" style="$2"
  [[ -d "$target" ]] || return 0
  case "$style" in
    per-skill)
      if [[ -d "$(skills_root)" ]]; then
        local skill
        while IFS= read -r skill; do
          [[ -L "$target/$skill" ]] && rm -f "$target/$skill"
        done < <(list_skills)
      else
        # Checkout is gone — scan the target dir for stale links pointing into
        # our plugin tree so we can still clean up.
        local link resolved
        for link in "$target"/*; do
          [[ -L "$link" ]] || continue
          resolved="$(readlink "$link" 2>/dev/null || true)"
          [[ "$resolved" == *"/understand-anything-plugin/skills/"* ]] || continue
          rm -f "$link"
        done
      fi
      ;;
    folder)
      [[ -L "$target/understand-anything" ]] && rm -f "$target/understand-anything"
      ;;
  esac
}

link_plugin_root() {
  if [[ -L "$PLUGIN_LINK" || -e "$PLUGIN_LINK" ]]; then
    printf '  • %s already exists, leaving as-is\n' "$PLUGIN_LINK"
  else
    ln -s "$REPO_DIR/understand-anything-plugin" "$PLUGIN_LINK"
    printf '  ✓ %s → %s\n' "$PLUGIN_LINK" "$REPO_DIR/understand-anything-plugin"
  fi
}

install_claude() {
  require_reviewed_checkout
  local src="$REPO_DIR/understand-anything-plugin"
  local dest="$HOME/.claude/plugins/understand-anything"
  if [[ ! -f "$src/.claude-plugin/plugin.json" ]]; then
    printf 'Plugin manifest not found: %s\n' "$src/.claude-plugin/plugin.json" >&2
    exit 1
  fi
  rm -rf "$dest"
  mkdir -p "$dest"
  # Copy the real tree. Claude Code does not follow a symlinked plugin root.
  # Leave dependency and build output behind; this checkout stays the source.
  tar -C "$src" \
    --exclude node_modules \
    --exclude dist \
    --exclude coverage \
    -cf - . | tar -C "$dest" -xf -
  tr -d '[:space:]' < "$REPO_DIR/PINNED_BASE" > "$dest/.fork-pinned-base"
  printf '\n✓ Installed a copy of this reviewed checkout for Claude Code\n'
  printf '  %s\n' "$dest"
  printf '\n  Start Claude Code with that copy:\n'
  printf '    claude --plugin-dir %q\n' "$dest"
  printf '\n  Or load this checkout directly (no second copy):\n'
  printf '    claude --plugin-dir %q\n' "$src"
  printf '\n  Do not install the upstream marketplace plugin. Re-run ./install.sh claude\n'
  printf '  only after a new security review. See SAFE-USE.md.\n'
}

uninstall_claude() {
  local dest="$HOME/.claude/plugins/understand-anything"
  if [[ -f "$dest/.fork-pinned-base" ]]; then
    rm -rf "$dest"
    printf '  ✓ removed %s\n' "$dest"
  elif [[ -e "$dest" ]]; then
    printf '  • %s was not created by this installer; left in place\n' "$dest"
  else
    printf '  • no Claude Code copy at %s\n' "$dest"
  fi
}

cmd_install() {
  local id="$1"
  local row target style
  row="$(resolve_platform "$id")"
  target="$(printf '%s\n' "$row" | cut -d'|' -f2)"
  style="$(printf '%s\n' "$row" | cut -d'|' -f3)"

  if [[ "$id" == "claude" ]]; then
    install_claude
    return
  fi

  require_reviewed_checkout
  printf -- '→ Linking skills for %s (%s → %s)\n' "$id" "$style" "$target"
  link_skills "$target" "$style"
  printf -- '→ Linking universal plugin root\n'
  link_plugin_root

  if [[ "$id" == "kiro" ]]; then
    printf -- '→ Creating Kiro agent configuration\n'
    mkdir -p "$HOME/.kiro/agents"
    local plugin_root="$REPO_DIR/understand-anything-plugin"

    # Build the "resources" list dynamically from the agent definitions in the
    # repo so it never drifts as agents are added or removed. Deterministic
    # order via LC_ALL=C sort; no external deps (no jq) so it runs anywhere.
    local resources="" agent_md
    while IFS= read -r agent_md; do
      [[ -n "$agent_md" ]] || continue
      [[ -n "$resources" ]] && resources+=$',\n'
      resources+="    \"file://$agent_md\""
    done < <(find "$plugin_root/agents" -maxdepth 1 -type f -name '*.md' | LC_ALL=C sort)

    cat > "$HOME/.kiro/agents/understand.json" <<KIROEOF
{
  "name": "understand",
  "description": "Analyze codebase into interactive knowledge graph — Understand Anything",
  "prompt": "file://$plugin_root/skills/understand/SKILL.md",
  "tools": ["read", "write", "shell", "grep", "glob", "code", "subagent"],
  "resources": [
$resources
  ]
}
KIROEOF
    printf '  ✓ %s\n' "$HOME/.kiro/agents/understand.json"
  fi

  printf '\n✓ Installed Understand-Anything for %s\n' "$id"
  printf '  Restart your CLI or IDE to pick up the skills.\n'
  if [[ "$id" == "codex" ]]; then
    printf '\n  Tip: Codex invokes skills with $ instead of / — type $understand, not /understand.\n'
  fi
  if [[ "$id" == "vscode" ]]; then
    printf '\n  Tip: VS Code can also auto-discover the plugin by opening this repo\n'
    printf '       directly (it reads .copilot-plugin/plugin.json), no symlinks needed.\n'
  fi
  if [[ "$id" == "kiro" ]]; then
    printf '\n  Usage: kiro-cli chat --agent understand "Analyze this project"\n'
  fi
  if [[ "$id" == "devin" ]]; then
    printf '\n  Tip: point Devin at this checkout. Do not install the upstream marketplace plugin.\n'
    printf '       Automatic update hooks are disabled in this fork.\n'
  fi
}

cmd_uninstall() {
  local id="$1"
  local row target style
  row="$(resolve_platform "$id")"
  target="$(printf '%s\n' "$row" | cut -d'|' -f2)"
  style="$(printf '%s\n' "$row" | cut -d'|' -f3)"

  if [[ "$id" == "claude" ]]; then
    printf -- '→ Removing Claude Code copy\n'
    uninstall_claude
    return
  fi

  printf -- '→ Removing skill links for %s\n' "$id"
  unlink_skills "$target" "$style"
  if [[ "$id" == "kiro" && -f "$HOME/.kiro/agents/understand.json" ]]; then
    rm -f "$HOME/.kiro/agents/understand.json"
    printf '  ✓ removed %s\n' "$HOME/.kiro/agents/understand.json"
  fi
  if [[ -L "$PLUGIN_LINK" ]]; then
    rm -f "$PLUGIN_LINK"
    printf '  ✓ removed %s\n' "$PLUGIN_LINK"
  fi
  if [[ -d "$REPO_DIR" ]]; then
    printf '\nThe checkout at %s was kept (other platforms may still use it).\n' "$REPO_DIR"
    printf 'To remove it: rm -rf "%s"\n' "$REPO_DIR"
  fi
}

cmd_update() {
  printf '%s\n' 'This fork does not pull updates. install.sh --update would follow a moving branch.' >&2
  printf '%s\n' 'Upgrades need a fresh security review of a specific commit. See SAFE-USE.md.' >&2
  exit 1
}

usage() {
  cat <<USAGE
Understand-Anything installer

Usage:
  install.sh [<platform>]            Link skills from this reviewed checkout
  install.sh --update                Refuses. Upgrades need a new security review
  install.sh --uninstall <platform>  Remove links for <platform>
  install.sh --help

Supported platforms:
$(platform_ids | sed 's/^/  - /')

This script does not clone or pull. Run it from a checkout whose history
contains the commit in PINNED_BASE. See SAFE-USE.md.
USAGE
}

main() {
  case "${1:-}" in
    -h|--help)
      usage
      ;;
    --update)
      cmd_update
      ;;
    --uninstall)
      shift
      if [[ -z "${1:-}" ]]; then
        printf '%s\n' '--uninstall requires a platform argument' >&2
        usage >&2
        exit 1
      fi
      cmd_uninstall "$1"
      ;;
    "")
      local id
      id="$(prompt_platform)"
      cmd_install "$id"
      ;;
    -*)
      printf 'Unknown option: %s\n' "$1" >&2
      usage >&2
      exit 1
      ;;
    *)
      cmd_install "$1"
      ;;
  esac
}

main "$@"
