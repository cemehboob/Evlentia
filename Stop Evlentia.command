#!/usr/bin/env bash
# Double-click this file from anywhere to cleanly stop all local Evlentia services.

export EVLENTIA_DIR="/Users/ejazmehboob/projects/Evlentia"
"$EVLENTIA_DIR/scripts/evlentia.sh" stop

echo ""
read -n 1 -s -r -p "Press any key to close this window..."
echo ""
