#!/bin/sh
# Waits for the rehearsal and shows what happened.
f="-f compose.yml -f rehearse/compose.yml"
docker compose $f up -d --force-recreate || exit 1
code=$(docker wait note-taker-server-stand-in-1)
docker compose $f logs --no-log-prefix stand-in | tail -40; echo "== bot"; docker compose $f logs --no-log-prefix bot | tail -60
echo "result code: $code"; exit "$code"
