# The meeting bot: Vexa (Apache-2.0), one exact version, built from source so it also runs on Oracle's free ARM server.
FROM mcr.microsoft.com/playwright:v1.56.0-noble AS build
ENV CI=1 PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/* && npm install -g pnpm@11.7.0
WORKDIR /app
# v0.12.28. To upgrade: README, "New Vexa version".
ARG VEXA_COMMIT=f1a62fbbdfd2c98cb162582d82c31fe8102acc89
RUN git init -q . && git remote add origin https://github.com/Vexa-ai/vexa && git fetch -q --depth 1 origin $VEXA_COMMIT && git checkout -q FETCH_HEAD && test "$(git rev-parse HEAD)" = "$VEXA_COMMIT"
COPY open-join.patch /tmp/
RUN git apply --check /tmp/open-join.patch && git apply /tmp/open-join.patch
RUN pnpm install --frozen-lockfile --filter "@vexa/bot..." --filter "@vexa/capture-codec" --filter "@vexa/gmeet-capture" --filter "@vexa/mixed-capture-core" --filter "@vexa/record-chunker" --filter "@vexa/jitsi-capture" --filter "@vexa/teams-capture" --filter "@vexa/zoom-capture" \
 && for p in capture-codec gmeet-capture mixed-capture-core record-chunker jitsi-capture teams-capture zoom-capture; do pnpm --filter "@vexa/$p" run build || exit 1; done \
 && pnpm --workspace-concurrency=1 --filter "@vexa/bot..." run build && cp core/meetings/services/bot/dist/browser-utils.global.js /app/ && rm -rf .git

FROM mcr.microsoft.com/playwright:v1.56.0-noble
RUN apt-get update && apt-get install -y --no-install-recommends xvfb && rm -rf /var/lib/apt/lists/*
COPY --from=build /app /app
COPY agent /app/agent
RUN sed -i 's/\r$//' /app/agent/*.sh && chmod 755 /app/agent/*.sh && mkdir -p /app/storage && chown pwuser /app/storage
ENV NODE_ENV=production DISPLAY=:99 HOME=/tmp/home BOT_DIR=/app/core/meetings/services/bot PLAYWRIGHT_BROWSERS_PATH=/ms-playwright VEXA_VERSION=v0.12.28
USER pwuser
CMD ["/app/agent/start.sh"]
