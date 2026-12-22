#!/usr/bin/env bash
# Writes SHA256SUMS and an armored detached GPG signature for every release artifact in a directory, then verifies them.
# Key: whatever secret key is in $GNUPGHOME (imported by the workflow from the GPG_PRIVATE_KEY secret). Passphrase (if any): $GPG_PASSPHRASE.
# Never prints key material. Created by AarushLohit.
set -euo pipefail
dir=${1:?usage: sign-artifacts.sh <dir>}; cd "$dir"
shopt -s nullglob; files=(); for f in *.deb *.AppImage *.AppImage.tar.gz *.exe *.dmg latest.json *.sig; do [ -f "$f" ] && files+=("$f"); done; [ ${#files[@]} -gt 0 ] || { echo "no artifacts in $dir" >&2; exit 2; }
sha256sum "${files[@]}" > SHA256SUMS
for f in "${files[@]}" SHA256SUMS; do
  [[ $f == *.asc ]] && continue
  if [ -n "${GPG_PASSPHRASE:-}" ]; then printf '%s' "$GPG_PASSPHRASE" | gpg --batch --yes --pinentry-mode loopback --passphrase-fd 0 --armor --detach-sign -o "$f.asc" "$f"
  else gpg --batch --yes --armor --detach-sign -o "$f.asc" "$f"; fi
  gpg --batch --verify "$f.asc" "$f" 2>/dev/null
done
sha256sum --check --quiet SHA256SUMS; echo "signed and verified ${#files[@]} artifact(s) + SHA256SUMS"
