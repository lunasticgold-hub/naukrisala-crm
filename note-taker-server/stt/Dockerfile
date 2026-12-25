# Speech to text on the CPU. The model is inside the image, so this container needs no internet at all.
FROM python:3.12-slim
RUN pip install --no-cache-dir faster-whisper==1.2.1 ctranslate2==4.9.4 huggingface_hub
RUN python -c "from huggingface_hub import snapshot_download as d; d('deepdml/faster-whisper-large-v3-turbo-ct2', revision='4df90f75321148c3a29a9e2351b7ddf8f5b115a8', local_dir='/models/turbo')"
COPY stt/server.py stt/glossary.py /app/
# Tried out here once, so a small laptop does not have to at every start
RUN cd /app && STT_MODEL=/models/turbo PYTHONDONTWRITEBYTECODE=1 python -c "import server, numpy as np; server.load(); server.listen(np.zeros(16000, np.int16)); print('model works')"
USER nobody
ENV HF_HUB_OFFLINE=1 STT_MODEL=/models/turbo PYTHONDONTWRITEBYTECODE=1
CMD ["python", "/app/server.py"]
