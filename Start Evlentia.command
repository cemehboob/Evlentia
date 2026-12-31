#!/usr/bin/env bash
# Double-click this file from anywhere (Desktop, Applications, or project folder)
# to start Evlentia locally and open it in your browser.

export EVLENTIA_DIR="/Users/ejazmehboob/projects/Evlentia"
"$EVLENTIA_DIR/scripts/evlentia.sh" start

# Open Evlentia in the default browser on macOS
if command -v open >/dev/null 2>&1; then
  open "http://localhost:3000"
fi

echo ""
echo "You can close this window — Evlentia will keep running in the background."
echo "Run 'Stop Evlentia.command' whenever you want to shut it down."
read -n 1 -s -r -p "Press any key to close this window..."
echo ""
