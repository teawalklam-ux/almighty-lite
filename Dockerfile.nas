# Offline engine variant: provide trusted vendor/yt-dlp before building.
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build

FROM node:22-bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates ffmpeg python3 smbclient && rm -rf /var/lib/apt/lists/*
COPY vendor/yt-dlp /usr/local/bin/yt-dlp
RUN chmod 0755 /usr/local/bin/yt-dlp
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force && mkdir -p /data && chown node:node /data
COPY --from=build /app/dist ./dist
COPY api ./api
COPY browser-extension ./browser-extension
COPY scripts/setup-models.mjs ./scripts/setup-models.mjs
COPY server.mjs LICENSE THIRD_PARTY_NOTICES.md ./
ENV NODE_ENV=production PORT=4174 HOST=0.0.0.0 DATA_DIR=/data YT_DLP_PATH=/usr/local/bin/yt-dlp FFMPEG_PATH=/usr/bin/ffmpeg
USER node
VOLUME ["/data"]
EXPOSE 4174
HEALTHCHECK --interval=30s --timeout=15s --start-period=30s --retries=3 CMD node -e "fetch('http://127.0.0.1:4174/api/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node", "server.mjs"]
