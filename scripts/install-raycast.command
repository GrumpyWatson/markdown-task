#!/bin/bash
# The second way to add the Raycast extension, if the button in the settings does not work. It stays after this window is closed.
cd "$(dirname "$0")/.." || exit 1
. scripts/shell.sh raycast.log

need node "Node.js is missing. Get it from nodejs.org (LTS), then run this file again."
[ -d /Applications/Raycast.app ] || [ -d "$HOME/Applications/Raycast.app" ] || stop "Raycast is not installed."

step "Loading the dependencies"
npm ci --prefix raycast --no-audit --no-fund || stop "The dependencies could not be loaded."
node scripts/build-raycast.mjs --core || stop "The shared code could not be copied."

step "Adding the extension to Raycast"
open -a Raycast
sleep 2
( cd raycast && exec ./node_modules/.bin/ray develop ) > raycast-develop.log 2>&1 &
pid=$!
for _ in $(seq 60); do
  grep -qi "built extension successfully" raycast-develop.log && built=1 && break
  kill -0 "$pid" 2>/dev/null || break
  sleep 1
done
[ -n "$built" ] && sleep 3
kill -INT "$pid" 2>/dev/null
wait "$pid" 2>/dev/null
[ -n "$built" ] || stop "Raycast did not accept the extension. Are you signed in to Raycast? See raycast-develop.log."
finish "In Raycast, type “New Task”, “Today”, “Search Tasks”, “Finish Task” or “Waiting For”."
