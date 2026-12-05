#!/usr/bin/env bash
# Pull the latest 3D map from Alain's repo (remote "upstream") into this one.
# Keeps only his Berkeley map files, drops the rest of his site, regenerates
# playground/game.html, and commits the merge.
set -euo pipefail
cd "$(dirname "$0")"

if [ -n "$(git status --porcelain)" ]; then
  echo "Commit or stash your changes first." >&2; exit 1
fi

KEEP='^(assets/toy\.css|playground/berkeley\.html|playground/berkeley/|\.nojekyll$|\.gitignore$)'   # Alain's files we use
OURS='^(README\.md|index\.html|sync-map\.sh|game/|tools/|playground/game\.html)'                     # our files

git fetch upstream
if git merge-base --is-ancestor upstream/main HEAD; then
  echo "Already up to date with upstream."; exit 0
fi

git merge --no-commit --no-ff upstream/main || true

# Our own files always stay as they are here, whatever he did to the same paths
# (e.g. his README or homepage), conflicting or not.
{ git diff --cached --name-only HEAD; git diff --name-only --diff-filter=U; } | sort -u | { grep -E "$OURS" || true; } | while read -r f; do
  if git cat-file -e "HEAD:$f" 2>/dev/null; then git checkout HEAD -- "$f"; else git rm -qf -- "$f"; fi
done
# His files we don't use: ones he edited that we had deleted, and ones he added.
git diff --name-only --diff-filter=U | { grep -vE "$KEEP|$OURS" || true; } | xargs -r git rm -qf --
git diff --cached --name-only --diff-filter=A | { grep -vE "$KEEP|$OURS" || true; } | xargs -r git rm -qf --

if [ -n "$(git diff --name-only --diff-filter=U)" ]; then
  echo "Conflicts left to resolve by hand:" >&2
  git diff --name-only --diff-filter=U >&2
  exit 1
fi

python3 -I tools/make_game_page.py
git add playground/game.html
git commit -q -m "Sync 3D map from upstream ($(git rev-parse --short upstream/main))"
echo "Synced to upstream $(git rev-parse --short upstream/main)."
