#!/bin/sh
set -eu

CDPATH= cd -P "$(dirname "$0")/.."
binary="$PWD/dist/upit-cli"
bin_dir="${HOME:?}/.local/bin"

if [ ! -f "$binary" ] || [ ! -x "$binary" ]; then
  echo "Missing executable $binary. Run 'bun run build' first." >&2
  exit 1
fi

mkdir -p "$bin_dir"
ln -sfv "$binary" "$bin_dir/"
