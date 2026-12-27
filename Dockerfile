# One container, one port: the server serves the API and web's built assets on the same origin.
ARG NODE_VERSION=22-alpine
# The extractor the image brings, and the platform it is built for, which BuildKit sets. The daily
# update keeps anything newer in the data folder (server/src/music/update.ts).
ARG YTDLP_VERSION=2026.10.26
ARG TARGETARCH

FROM node:${NODE_VERSION} AS base
RUN corepack enable
WORKDIR /app

# Every workspace dependency, dev ones included, to build web. No compiler: better-sqlite3
# ships a prebuilt musl binary (scripts/repo/install.test.mjs).
FROM base AS deps
COPY . .
RUN --mount=type=cache,id=auralis-pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile

FROM deps AS build
RUN pnpm --filter @auralis/web build

# Only what the server needs at runtime.
FROM base AS prod-deps
COPY . .
RUN --mount=type=cache,id=auralis-pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --prod --filter "@auralis/server..."

# yt-dlp's one-folder form: no Python to carry, and 0.7 s to start where the one-file form unpacks on
# every call. Each platform's archive is pinned by its published SHA-256. Only FROM lines see a global
# ARG: each stage that uses one names it again (scripts/guards/image.test.mjs).
FROM node:${NODE_VERSION} AS extractor-amd64
ARG YTDLP_VERSION
ADD --checksum=sha256:c3a67f7c14d4cbf876e7801039237fc16b929a629c72f9c785ec3fdc8aa40748 \
    https://github.com/yt-dlp/yt-dlp/releases/download/${YTDLP_VERSION}/yt-dlp_musllinux.zip /tmp/yt-dlp.zip

FROM node:${NODE_VERSION} AS extractor-arm64
ARG YTDLP_VERSION
ADD --checksum=sha256:1648beeb7b0c78b471654262697066c016783d33813659367a5c274828ba3240 \
    https://github.com/yt-dlp/yt-dlp/releases/download/${YTDLP_VERSION}/yt-dlp_musllinux_aarch64.zip /tmp/yt-dlp.zip

FROM extractor-${TARGETARCH} AS extractor
ARG YTDLP_VERSION
RUN mkdir -p /opt/yt-dlp/${YTDLP_VERSION} && cd /opt/yt-dlp/${YTDLP_VERSION} \
    && unzip -q /tmp/yt-dlp.zip && mv yt-dlp_musllinux* yt-dlp && chmod -R a+rX . && chmod 755 yt-dlp

FROM node:${NODE_VERSION} AS final
RUN addgroup -S auralis && adduser -S auralis -G auralis
# python3 for one call Node cannot make: the FICLONERANGE ioctl that keeps a tagged album's audio
# sharing the torrent's disk blocks (server/src/music/audio/cloneRange.ts).
RUN apk add --no-cache python3
WORKDIR /app

COPY --from=prod-deps --chown=auralis:auralis /app/node_modules ./node_modules
COPY --from=prod-deps --chown=auralis:auralis /app/server/node_modules ./server/node_modules
COPY --from=prod-deps --chown=auralis:auralis /app/schema/node_modules ./schema/node_modules
COPY --chown=auralis:auralis schema/package.json ./schema/package.json
COPY --chown=auralis:auralis schema/src ./schema/src
COPY --chown=auralis:auralis server/package.json ./server/package.json
# server/src arrives as main.ts and what it imports: .dockerignore keeps out its tests, the
# recordings and the recorder (scripts/guards/image.test.mjs).
COPY --chown=auralis:auralis server/src ./server/src
COPY --from=build --chown=auralis:auralis /app/web/dist ./web/dist
# Outside /app, owned by root: it only ever runs, and writes nowhere but its home in the data folder.
COPY --from=extractor /opt/yt-dlp /opt/yt-dlp
ARG YTDLP_VERSION
ENV EXTRACTOR_PATH=/opt/yt-dlp/${YTDLP_VERSION}/yt-dlp

# The commit this image is built from, which /api/health reports. Declared here, last, so a new
# commit rebuilds only the layers below it. CI, Publish and Release pass it.
ARG AURALIS_COMMIT
ENV AURALIS_COMMIT=${AURALIS_COMMIT} \
    NODE_ENV=production \
    UV_THREADPOOL_SIZE=8 \
    PORT=8787 \
    DATA_DIR=/data \
    WEB_DIST_DIR=/app/web/dist

RUN mkdir -p /data && chown auralis:auralis /data
VOLUME ["/data"]

USER auralis
EXPOSE 8787 8788

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/api/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Node itself is PID 1, with tsx as its loader, so docker stop's SIGTERM reaches main.ts, which
# closes the database before it exits. The tsx CLI would relay it and SIGKILL a slow child.
# The image's second entry is the stubs sidecar, which compose runs as root with CAP_SYS_ADMIN, no
# port and the media mounted: `node --import tsx src/stubs/main.ts`. Its fanotify reader holds one
# libuv thread while it waits for events, so the image runs 8 (UV_THREADPOOL_SIZE above), not 4:
# libuv reads it once, before any thread starts, so it is set here and not in code. Its fanotify, xattr and
# fallocate calls go through koffi's prebuilt musl binary (server/src/stubs/libc.ts).
WORKDIR /app/server
CMD ["node", "--import", "tsx", "src/main.ts"]
