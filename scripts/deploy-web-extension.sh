#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET_DIR="${HOME}/.t3-extensions/active"
TAR_OUT=""
SKIP_BUILD=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --target)
      TARGET_DIR="$2"
      shift 2
      ;;
    --tar)
      TAR_OUT="$2"
      shift 2
      ;;
    --skip-build)
      SKIP_BUILD=1
      shift
      ;;
    *)
      echo "Unknown argument: $1" >&2
      exit 1
      ;;
  esac
done

if [[ "$SKIP_BUILD" -eq 0 ]]; then
  echo "Building apps/web..."
  (cd "$ROOT_DIR/apps/web" && COREPACK_ENABLE_DOWNLOAD_PROMPT=0 VITE_HTTP_URL= VITE_WS_URL= pnpm exec vp build)
fi

DIST_DIR="$ROOT_DIR/apps/web/dist"
if [[ ! -d "$DIST_DIR" ]]; then
  echo "Build output not found: $DIST_DIR" >&2
  exit 1
fi

if [[ -n "$TAR_OUT" ]]; then
  mkdir -p "$(dirname "$TAR_OUT")"
  COPYFILE_DISABLE=1 tar -czf "$TAR_OUT" --exclude='*.map' -C "$DIST_DIR" .
  echo "Packaged archive: $TAR_OUT"
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT
COPYFILE_DISABLE=1 tar -cf - --exclude='*.map' -C "$DIST_DIR" . | tar -xf - -C "$TMP_DIR"

mkdir -p "$(dirname "$TARGET_DIR")"
rm -rf "$TARGET_DIR"
mv "$TMP_DIR" "$TARGET_DIR"
echo "Deployed custom frontend to $TARGET_DIR (press Cmd+Shift+R in T3 Code to reload)"
