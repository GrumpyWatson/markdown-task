#!/bin/bash
# Builds Markdown Task on this Mac and puts it into the Applications folder of the user.
cd "$(dirname "$0")" || exit 1
. scripts/shell.sh build.log
APP="$HOME/Applications/Markdown Task.app"
BUILT="src-tauri/target/release/bundle/macos/Markdown Task.app"
ID="io.github.jnbp.markdown-task"

step "1/4  Checking the tools"
xcode-select -p >/dev/null 2>&1 || { xcode-select --install; stop "Apple's developer tools are missing. Install them in the window that is opening, then run this file again."; }
need node "Node.js is missing. Get it from nodejs.org (LTS), then run this file again."
need cargo "Rust is missing. Install it from rustup.rs, then run this file again."
sw_vers -productVersion; uname -m; node --version; cargo --version
node -e 'process.exit(parseInt(process.versions.node) >= 22 ? 0 : 1)' || stop "Node.js is too old, version 22 or newer is needed."
rustc --version | awk '{ split($2, v, "."); exit !(v[1] > 1 || v[2] >= 94) }' || stop "Rust is too old, version 1.94 or newer is needed. Run “rustup update stable”, then this file again."

step "2/4  Loading the dependencies and running the tests"
npm ci --no-audit --no-fund || stop "The dependencies could not be loaded."
npm test || stop "A test failed. Nothing was installed."

step "3/4  Building the app (takes a few minutes the first time)"
# The compiler would otherwise write the folders of this user into the program.
export RUSTFLAGS="--remap-path-prefix=$HOME=/build"
npm run app || stop "The app could not be built."
for trace in "$HOME" "$(id -un)" "$(hostname -s)"; do
  grep -rqaiF -- "$trace" "$BUILT" && stop "The finished app contains something personal (user name, folder or computer name). It was not installed."
done
codesign --verify --deep "$BUILT" || stop "The app is damaged."

step "4/4  Installing"
osascript -e "if application id \"$ID\" is running then tell application id \"$ID\" to quit" >/dev/null 2>&1
sleep 2
mkdir -p "$HOME/Applications"
if [ -d "$APP" ]; then mv "$APP" "$HOME/.Trash/Markdown Task $(date +%Y-%m-%d-%H%M%S).app" || stop "The old version could not be moved into the trash."; fi
ditto "$BUILT" "$APP" || stop "The app could not be copied."
open "$APP"
finish "Markdown Task is in the Applications folder of your home folder and has been started."
