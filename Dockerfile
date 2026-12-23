# Platform-neutral container for local use or a verified free container host.
# Production data belongs in Neon PostgreSQL (DATABASE_URL); this image does
# not require a paid registry, disk, or host. Render Free uses render.yaml
# with the Node runtime instead of this Dockerfile.
FROM node:22-alpine

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY index.html style.css script.js data.js favicon.svg og-image.svg robots.txt site.webmanifest ./
COPY server ./server
COPY scripts ./scripts

RUN mkdir -p /app/data && chown -R node:node /app
USER node

# Only needed for the explicit local SQLite override; production uses Neon.
VOLUME ["/app/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT:-3000}/api/health/ready" >/dev/null || exit 1

# Migrations are idempotent and run before the server starts.
CMD ["sh", "-c", "node scripts/migrate.js && node server/server.js"]
