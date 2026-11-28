FROM node:20-slim

# Install Python, venv, and ffmpeg for audio decoding
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-pip \
    python3-venv \
    ffmpeg \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Create Python virtual environment and put it first in PATH
RUN python3 -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

# Install Python speech recognition dependencies
COPY whisper-service/requirements.txt ./whisper-service/requirements.txt
RUN pip install --no-cache-dir -r ./whisper-service/requirements.txt

# Store Hugging Face / faster-whisper model cache inside /app so non-root user 1000 can read it
ENV HF_HOME=/app/.cache/huggingface
RUN mkdir -p /app/.cache/huggingface /app/uploads

# Pre-download the Whisper "base" int8 model during image build to avoid cold-start downloads
RUN python -c "from faster_whisper import WhisperModel; WhisperModel('base', device='cpu', compute_type='int8')"

# Install Node.js dependencies
COPY package*.json ./
RUN npm ci --omit=dev

# Copy backend source
COPY . .

# Hugging Face Spaces runs containers as UID 1000
RUN chown -R 1000:1000 /app
USER 1000

ENV NODE_ENV=production
ENV PORT=7860

EXPOSE 7860

CMD ["npm", "start"]
