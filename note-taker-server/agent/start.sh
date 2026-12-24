#!/bin/bash
# A screen for the browser that exists only in memory, then the helper.
rm -f /tmp/.X99-lock; Xvfb :99 -screen 0 1280x720x24 -nolisten tcp >/dev/null 2>&1 &
exec node /app/agent/agent.mjs
