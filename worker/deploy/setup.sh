#!/usr/bin/env bash
# One-time setup of the NaukriSala free server on Ubuntu 22.04/24.04 (Oracle Cloud Always Free ARM, or any always-on PC).
# Run as the default user: bash setup.sh
set -euo pipefail
cd "$(dirname "$0")"
echo "== NaukriSala free server setup =="
if ! command -v docker >/dev/null; then curl -fsSL https://get.docker.com | sudo sh; sudo usermod -aG docker "$USER"; fi
sudo apt-get install -y git iptables-persistent >/dev/null 2>&1 || true
# Oracle images block ports by default inside the VM as well as in the cloud console (open both).
for p in 80 443; do sudo iptables -C INPUT -p tcp --dport $p -j ACCEPT 2>/dev/null || sudo iptables -I INPUT 6 -p tcp --dport $p -j ACCEPT; done
sudo iptables -C INPUT -p udp --dport 10000 -j ACCEPT 2>/dev/null || sudo iptables -I INPUT 6 -p udp --dport 10000 -j ACCEPT
sudo netfilter-persistent save >/dev/null 2>&1 || true

IP=$(curl -fsS https://api.ipify.org)
DOMAIN="${IP//./-}.sslip.io"   # free name that points at this IP, so HTTPS works without buying a domain
if [ ! -f .env ]; then
  cp .env.example .env
  read -rp "Publishable key (from CRM Vercel settings, starts sb_publishable_): " ANON
  read -rsp "Server key from CRM → Settings → Free server (hidden while typing): " TOK; echo
  sed -i "s|^SUPABASE_ANON_KEY=.*|SUPABASE_ANON_KEY=$ANON|; s|^WORKER_TOKEN=.*|WORKER_TOKEN=$TOK|; s|^SESSION_SECRET=.*|SESSION_SECRET=$(openssl rand -hex 32)|" .env
  sed -i "s|EXAMPLE.sslip.io|$DOMAIN|g" .env
  sed -i "s|^WHISPER_THREADS=.*|WHISPER_THREADS=$(nproc)|" .env
  chmod 600 .env
fi
set -a; . ./.env; set +a
cat > Caddyfile <<C
$WORKER_HOST {
  request_body { max_size ${MAX_UPLOAD_MB}MB }
  reverse_proxy localhost:8080
}
$MEET_HOST {
  reverse_proxy localhost:8000
}
C

# Jitsi Meet (official open-source docker setup) for free internal meetings
if [ ! -d jitsi ]; then
  TAG=$(curl -fsS https://api.github.com/repos/jitsi/docker-jitsi-meet/releases/latest | grep -m1 '"tag_name"' | cut -d'"' -f4)
  git clone -q --depth 1 --branch "$TAG" https://github.com/jitsi/docker-jitsi-meet jitsi
  (cd jitsi && cp env.example .env && ./gen-passwords.sh && mkdir -p ~/.jitsi-meet-cfg/{web,transcripts,prosody/config,prosody/prosody-plugins-custom,jicofo,jvb,jigasi,jibri} \
    && sed -i "s|^#\?PUBLIC_URL=.*|PUBLIC_URL=$JITSI_URL|; s|^#\?HTTP_PORT=.*|HTTP_PORT=8000|; s|^#\?HTTPS_PORT=.*|HTTPS_PORT=8443|; s|^#\?TZ=.*|TZ=Asia/Kolkata|; s|^#\?JVB_ADVERTISE_IPS=.*|JVB_ADVERTISE_IPS=$IP|" .env \
    && printf "\nDISABLE_HTTPS=1\nENABLE_HTTP_REDIRECT=0\nENABLE_LETSENCRYPT=0\nENABLE_PREJOIN_PAGE=1\n" >> .env)
fi
(cd jitsi && sudo docker compose up -d)

sudo docker compose up -d --build
echo "Downloading the local AI model (about 4.7 GB, one time)..."
sudo docker compose exec -T ollama ollama pull qwen2.5:7b-instruct
echo
echo "Done. In the CRM → Settings → Free server you should see 'Online' within a minute."
echo "Server address: $PUBLIC_URL"
echo "Jitsi address:  $JITSI_URL"
echo "Remember: in Oracle Cloud console → your VCN → Security list, allow TCP 80, 443 and UDP 10000."
