#!/bin/bash
# Installs Sinhala Subs into Premiere Pro for this user (no admin rights).
# Links the extension folder to this repo, so a code change is live on the
# next panel reload. Pass --copy to copy instead of link.
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
DEST="$HOME/Library/Application Support/Adobe/CEP/extensions/lk.srimal.sinhalasubs"
for v in 9 10 11 12 13; do defaults write "com.adobe.CSXS.$v" PlayerDebugMode 1; done
mkdir -p "$(dirname "$DEST")"
rm -rf "$DEST"
if [ "$1" = "--copy" ]; then
  rsync -a --exclude .git --exclude install.cmd --exclude .debug --exclude docs --exclude test --exclude tools --exclude vendor "$HERE/" "$DEST/"
else
  ln -s "$HERE" "$DEST"
fi
echo "Installed at $DEST"
echo "Restart Premiere Pro, then Window > Extensions > Sinhala Subs."
