# base de cidades (onde a foto foi tirada): montada uma vez só, na máquina que monta a imagem
FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS geo
RUN apt-get update && apt-get install -y --no-install-recommends unzip ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /b
COPY tools ./tools
RUN node tools/geo-build.js

FROM node:22-bookworm-slim
LABEL org.opencontainers.image.source=https://github.com/vitoralbert61-a11y/lumen-app
LABEL org.opencontainers.image.description="Lumen: galeria e backup de fotos para o Umbrel"

# ffmpeg: miniaturas e duração dos vídeos · heif-convert: fotos HEIC do iPhone/Samsung
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg libheif-examples tini \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
# o onnxruntime já vem com os binários; tira o que não é deste processador
RUN ONNXRUNTIME_NODE_INSTALL=skip npm ci --omit=dev && npm cache clean --force \
 && rm -rf node_modules/onnxruntime-web \
 && A="$(case "$(uname -m)" in aarch64) echo arm64;; *) echo x64;; esac)" \
 && find node_modules/onnxruntime-node/bin/napi-v6 -mindepth 1 -maxdepth 1 ! -name linux -exec rm -rf {} + \
 && find node_modules/onnxruntime-node/bin/napi-v6/linux -mindepth 1 -maxdepth 1 ! -name "$A" -exec rm -rf {} +
COPY --from=geo /b/geo ./geo
COPY server.js smart.js faces.js geo.js memories.js dupes.js ./
COPY public ./public

ENV NODE_ENV=production PORT=4700 PHOTOS_DIR=/fotos DATA_DIR=/data TZ=America/Sao_Paulo
EXPOSE 4700
USER node
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "--disable-warning=ExperimentalWarning", "server.js"]
