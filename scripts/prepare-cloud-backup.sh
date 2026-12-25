#!/usr/bin/env bash
set -euo pipefail
if [[ "${CLOUD_BACKUP_ENABLED:-}" != true && "${1:-}" != --test ]]; then exit 0; fi
source /etc/os-release
[[ "$(uname -m)" == x86_64 ]] || exit 1
case "$ID-$VERSION_ID" in
  debian-11) target=debian11; sha=7c0d5db529dab4ac3dd80c5c30399c6a55802eb5697be4016944fd4aee46d408 ;;
  debian-12) target=debian12; sha=8f25dcd1d769560fae1b5e724dc0c5eba54f2410dd293a9bab62be055507e521 ;;
  debian-13) target=debian13; sha=5a74b5bebfe1421f338a25ecd80f8e6173f6d47241ea243564b0a1c9f2278b3b ;;
  ubuntu-22.04) target=ubuntu2204; sha=2d56bb351383f7a42ffb866666631da8b7bcd82503b273e0c16d3be201ad12c1 ;;
  ubuntu-24.04) target=ubuntu2404; sha=20f43dcaa37f5a4841ac5a91da685a488a5ebbd81113c018e25a6b544cc350ea ;;
  ubuntu-26.04) target=ubuntu2604; sha=5ff5b95a8acf653e8236d043cc168351faa56bb6f577ecf507531065ef11bac0 ;;
  *) echo 'Unsupported Linux release for pinned MongoDB tools' >&2; exit 1 ;;
esac
name="mongodb-database-tools-$target-x86_64-100.20.1"
tmp=$(mktemp -d)
trap 'rm -f "$tmp/tools.tgz"; rmdir "$tmp"' EXIT
curl -fsSL --proto '=https' --max-time 120 --retry 2 "https://fastdl.mongodb.org/tools/db/$name.tgz" -o "$tmp/tools.tgz"
echo "$sha  $tmp/tools.tgz" | sha256sum -c -
mkdir -p dist/backup-tools
tar -xzf "$tmp/tools.tgz" -C dist/backup-tools --strip-components=2 "$name/bin/mongodump"
dist/backup-tools/mongodump --version
if [[ "${1:-}" == --test ]]; then
  tar -xzf "$tmp/tools.tgz" -C dist/backup-tools --strip-components=2 "$name/bin/mongorestore"
fi
