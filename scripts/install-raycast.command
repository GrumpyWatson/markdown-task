#!/bin/bash
# Adds the Raycast extension. It stays in Raycast after this window is closed.
cd "$(dirname "$0")/../raycast" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.homebrew/bin:$HOME/homebrew/bin:$PATH"
[ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1
# An own cache: the one of the user may hold files from an earlier "sudo npm".
export npm_config_cache="$PWD/../.npm-cache" npm_config_update_notifier=false
LOG="$PWD/../raycast.log"
: > "$LOG"
stop() { echo; echo "✗ $1" | tee -a "$LOG"; echo "RESULT: FAILED" >> "$LOG"; read -r -p "Press Enter to close this window. " _; exit 1; }

command -v node >/dev/null || stop "Node.js is missing. Get it from nodejs.org (LTS), then run this file again."
[ -d /Applications/Raycast.app ] || [ -d "$HOME/Applications/Raycast.app" ] || stop "Raycast is not installed."
echo "Loading the dependencies …"
npm ci --no-audit --no-fund >> "$LOG" 2>&1 || stop "The dependencies could not be loaded. See raycast.log."
open -a Raycast
sleep 2
echo "Adding the extension to Raycast …"
node ../scripts/raycast-core.mjs
./node_modules/.bin/ray develop >> "$LOG" 2>&1 &
PID=$!
for _ in $(seq 60); do
  grep -qi "built extension successfully" "$LOG" && break
  kill -0 $PID 2>/dev/null || stop "Raycast did not accept the extension. Are you signed in to Raycast? See raycast.log."
  sleep 1
done
grep -qi "built extension successfully" "$LOG" || { kill -INT $PID; stop "This took too long. See raycast.log."; }
sleep 3
kill -INT $PID 2>/dev/null; wait $PID 2>/dev/null
echo "RESULT: OK" >> "$LOG"
echo; echo "✓ Done. In Raycast, type “New Task”, “Today”, “Search Tasks”, “Finish Task” or “Waiting For”."
read -r -p "Press Enter to close this window. " _
