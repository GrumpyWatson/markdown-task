# For the files that people double-click: finds the tools, keeps a log, and waits before the window closes.
# The first argument is the name of the log.
export PATH="$HOME/.cargo/bin:/opt/homebrew/bin:/usr/local/bin:$HOME/.homebrew/bin:$HOME/homebrew/bin:$PATH"
[ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1
# An own cache: the one of the user may hold files from an earlier "sudo npm".
export npm_config_cache="$PWD/.npm-cache" npm_config_update_notifier=false
LOG="$1"
exec > >(tee "$LOG") 2>&1

step() { echo; echo "── $1"; }
pause() { [ -n "$NO_WAIT" ] || read -r -p "Press Enter to close this window. " _ < /dev/tty; }
stop() { echo; echo "✗ $1"; echo "  The log is in $LOG."; pause; exit 1; }
finish() { echo; echo "✓ Done. $1"; pause; }
need() { command -v "$1" >/dev/null || stop "$2"; }
