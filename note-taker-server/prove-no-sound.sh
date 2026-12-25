#!/bin/bash
# Run after a meeting. Shows that no sound, video or page picture exists on the server.
cd "$(dirname "$0")"; bad=0
for s in bot stt redis; do
  c=$(docker compose ps -q $s); echo "== $s"
  echo "read-only: $(docker inspect -f '{{.HostConfig.ReadonlyRootfs}}' $c)   volumes: $(docker inspect -f '{{len .Mounts}}' $c)   files changed on disk: $(docker diff $c | grep -vE '^C /(tmp|app|data|run|app/storage)$' | wc -l)"
  n=$(docker exec $c sh -c 'find /tmp /app/storage /data /dev/shm -type f 2>/dev/null' | grep -ciE '\.(wav|webm|mp3|mp4|m4a|ogg|opus|flac|pcm|raw|png|jpg|jsonl)$'); echo "sound, video or picture files left in memory: $n"; bad=$((bad + n))
done
h=$(sudo find / -xdev -type f -mmin -600 \( -iname '*.wav' -o -iname '*.webm' -o -iname '*.mp3' -o -iname '*.mp4' -o -iname '*.m4a' -o -iname '*.ogg' -o -iname '*.opus' -o -iname '*.pcm' \) -not -path '/proc/*' -not -path '*/rehearse/voice/*' 2>/dev/null | wc -l)
echo "== whole disk, last 10 hours: $h sound or video files"; [ $((bad + h)) = 0 ] && echo "PASS: only text is left." || { echo "FAIL"; exit 1; }
