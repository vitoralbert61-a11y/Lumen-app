FROM node:22-bookworm-slim
LABEL org.opencontainers.image.source=https://github.com/vitoralbert61-a11y/lumen-app
LABEL org.opencontainers.image.description="Lumen: galeria e backup de fotos para o Umbrel"

# ffmpeg: miniaturas e duração dos vídeos · heif-convert: fotos HEIC do iPhone/Samsung
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg libheif-examples tini \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server.js ./
COPY public ./public

ENV NODE_ENV=production PORT=4700 PHOTOS_DIR=/fotos DATA_DIR=/data TZ=America/Sao_Paulo
EXPOSE 4700
USER node
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "--disable-warning=ExperimentalWarning", "server.js"]
