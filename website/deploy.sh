#!/usr/bin/env bash
# Builds, tests and publishes website/dist to the gh-pages branch (GitHub Pages). Needs `gh auth login`. Created by AarushLohit.
set -euo pipefail
cd "$(dirname "$0")/.."
node --test tests/website/website.test.ts >/dev/null || { echo 'Site tests failed; nothing was published.' >&2; exit 1; }
node website/build.mjs
url=$(git remote get-url origin); name=$(git log -1 --format=%an); mail=$(git log -1 --format=%ae); work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
git init -q -b gh-pages "$work"; cd "$work"; git remote add origin "$url"
git config credential.helper ''; git config --add credential.helper '!gh auth git-credential'
if git ls-remote --exit-code origin gh-pages >/dev/null; then git fetch -q --depth 1 origin gh-pages; git reset -q --soft FETCH_HEAD; fi
cp -r "$OLDPWD/website/dist/." .; git add -A
if git diff --cached --quiet; then echo 'Already up to date.'; exit 0; fi
git -c user.name="$name" -c user.email="$mail" commit -q -m 'Publish practicum tutorials'; git push -q origin gh-pages; echo 'Published to gh-pages.'
