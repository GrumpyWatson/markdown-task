#!/bin/bash
# Builds Markdown Task on this Mac and puts it into the Applications folder of the user.
cd "$(dirname "$0")" || exit 1
export PATH="$HOME/.cargo/bin:/opt/homebrew/bin:/usr/local/bin:$HOME/.homebrew/bin:$HOME/homebrew/bin:$PATH"
[ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1
# An own cache: the one of the user may hold files from an earlier "sudo npm".
export npm_config_cache="$PWD/.npm-cache" npm_config_update_notifier=false
LOG="$PWD/build.log"
APP="$HOME/Applications/Markdown Task.app"
exec > >(tee "$LOG") 2>&1

stop() { echo; echo "✗ $1"; echo "  The log is in build.log."; echo "RESULT: FAILED"; [ -n "$NO_WAIT" ] || read -r -p "Press Enter to close this window. " _ < /dev/tty; exit 1; }
step() { echo; echo "── $1"; }

step "1/5  Checking the tools"
sw_vers -productVersion; uname -m
xcode-select -p >/dev/null 2>&1 || { xcode-select --install; stop "Apple's developer tools are missing. Install them in the window that is opening, then run this file again."; }
command -v node >/dev/null || stop "Node.js is missing. Get it from nodejs.org (LTS), then run this file again."
command -v cargo >/dev/null || stop "Rust is missing. Install it from rustup.rs, then run this file again."
node --version; cargo --version
if [ "$(rustc --version | awk '{split($2, v, "."); print (v[1] > 1 || v[2] >= 94) ? 1 : 0}')" != 1 ]; then
  command -v rustup >/dev/null || stop "Rust is too old, version 1.94 or newer is needed. Update it, then run this file again."
  read -r -p "Rust is too old. Update it with rustup now? (y/n) " yes < /dev/tty
  [ "$yes" = y ] || stop "The app cannot be built without a newer Rust."
  rustup update stable && rustup default stable || stop "Rust could not be updated."
fi
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)' || stop "Node.js is too old, version 22 or newer is needed."

step "2/5  Loading the dependencies"
npm ci --no-audit --no-fund || stop "The dependencies could not be loaded."

step "3/5  Running the tests"
npm test || stop "A test failed. Nothing was installed."

step "4/5  Building the app (takes a few minutes the first time)"
npm run build:raycast || stop "The Raycast extension could not be built."
# The compiler would otherwise write the folders of this user into the program.
export RUSTFLAGS="--remap-path-prefix=$HOME=/build"
npx tauri build --bundles app || stop "The app could not be built."
BUILT="src-tauri/target/release/bundle/macos/Markdown Task.app"
[ -d "$BUILT" ] || stop "The finished app was not found."
for trace in "$HOME" "$(id -un)" "$(id -F)" "$(hostname -s)"; do
  [ -n "$trace" ] && grep -rqaiF -- "$trace" "$BUILT" && stop "The finished app contains something personal (user name, path or computer name). It was not installed."
done
echo "No personal traces in the app."
codesign --verify --deep "$BUILT" || stop "The app is damaged."

step "5/5  Installing"
osascript -e 'if application id "io.github.jnbp.markdown-task" is running then tell application id "io.github.jnbp.markdown-task" to quit' >/dev/null 2>&1
sleep 1
mkdir -p "$HOME/Applications"
if [ -d "$APP" ]; then mv "$APP" "$HOME/.Trash/Markdown Task $(date +%Y-%m-%d-%H%M%S).app" || stop "The old version could not be replaced."; fi
ditto "$BUILT" "$APP" || stop "The app could not be copied."
open "$APP"
echo; echo "✓ Done. Markdown Task is in the Applications folder of your home folder and has been started."
echo "RESULT: OK"
[ -n "$NO_WAIT" ] || read -r -p "Press Enter to close this window. " _ < /dev/tty
