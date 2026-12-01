#!/usr/bin/env bash
# Copies what the Effect UI on Nitro playground runs into apps/eui-nitro:
#   packages/effect-ui-nitro/src and playground  ->  src/lib/effect-ui-nitro
#   packages/nitro-note-index                    ->  Modules/nitro-note-index
# The app then bundles exactly what the tests ran, and the note index is a
# local Nitro module the Nitro UI CLI finds under Modules/. Run it before
# `bun install` and after changing either package. Git ignores the copies.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
app="$here/apps/eui-nitro"
lib="$app/src/lib/effect-ui-nitro"
module="$app/Modules/nitro-note-index"

# Start empty, so a file deleted in a package is gone from the app too.
for dir in "$lib" "$module"; do
  if [ -d "$dir" ]; then find "$dir" -depth -delete; fi
done

mkdir -p "$lib"
(cd "$here/packages/effect-ui-nitro" && find src playground -type f ! -path 'src/testing/*' -print0) |
  while IFS= read -r -d '' file; do
    mkdir -p "$lib/$(dirname "$file")"
    cp "$here/packages/effect-ui-nitro/$file" "$lib/$file"
  done

mkdir -p "$module"
for part in Package.swift nitro.json ios android nitrogen src README.md; do
  cp -R "$here/packages/nitro-note-index/$part" "$module/"
done
# The module's own tests and tools stay behind: the app installs only what it runs.
node -e '
const fs = require("fs")
const [from, to] = process.argv.slice(1)
const manifest = JSON.parse(fs.readFileSync(from, "utf8"))
delete manifest.devDependencies
delete manifest.scripts
fs.writeFileSync(to, JSON.stringify(manifest, null, 2) + "\n")
' "$here/packages/nitro-note-index/package.json" "$module/package.json"

echo "Synced effect-ui-nitro into apps/eui-nitro/src/lib and nitro-note-index into apps/eui-nitro/Modules"
