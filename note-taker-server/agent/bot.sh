#!/bin/bash
# One meeting = one bot. Its cache, page pictures and everything else live in memory (tmpfs) and are wiped when it ends.
mkdir -p /app/storage/screenshots "$HOME"; cd "$BOT_DIR" && exec node dist/index.js
