#!/usr/bin/env bash
# Copies recordings + encrypted WhatsApp session + settings to a dated archive (run from deploy/). Restore: stop, untar, start.
set -euo pipefail; cd "$(dirname "$0")"
mkdir -p backups; f="backups/naukrisala-$(date +%F).tar.gz"
tar -czf "$f" .env Caddyfile data/wa-session.enc data/recordings 2>/dev/null || tar -czf "$f" .env Caddyfile data
echo "Saved $f. Download it with: scp ubuntu@<server-ip>:$(pwd)/$f ."
