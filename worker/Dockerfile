# NaukriSala free server image (works on ARM Oracle Always Free and on normal x86 PCs)
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg python3 python3-venv ca-certificates && rm -rf /var/lib/apt/lists/*
RUN python3 -m venv /opt/stt && /opt/stt/bin/pip install --no-cache-dir faster-whisper==1.1.*
# Speaker labels are optional and large (~2 GB). Build with --build-arg DIARIZE=1 to include them.
ARG DIARIZE=0
RUN if [ "$DIARIZE" = "1" ]; then /opt/stt/bin/pip install --no-cache-dir pyannote.audio==3.3.*; fi
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY transcribe.py ./
ENV PYTHON=/opt/stt/bin/python DATA_DIR=/data NODE_ENV=production
CMD ["node", "src/index.mjs"]
