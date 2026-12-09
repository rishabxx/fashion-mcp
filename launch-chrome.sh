#!/usr/bin/env bash
# Starts Chrome with remote debugging on a dedicated profile.
# Log in to Myntra / Ajio once in this window; the login persists in the profile dir.
# (Chrome refuses remote debugging on your default profile, hence the separate dir.)
PORT="${CDP_PORT:-9222}"
PROFILE="${FASHION_CHROME_PROFILE:-$HOME/.fashion-mcp-chrome}"
exec "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --remote-debugging-port="$PORT" \
  --user-data-dir="$PROFILE" \
  --no-first-run \
  "https://www.myntra.com" "https://www.ajio.com"
