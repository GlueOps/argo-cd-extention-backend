# syntax=docker/dockerfile:1@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183
FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f

WORKDIR /app

# Copy the package manifests (package.json + lockfile) first for better layer
# caching, then install with a strict, reproducible `npm ci` against the committed
# package-lock.json (fails fast on any lockfile drift).
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src

ENV PORT=8000 \
    NODE_ENV=production
EXPOSE 8000

# Run as a non-root user. node:*-alpine ships an unprivileged `node` user (uid 1000);
# this pairs with the Deployment's runAsNonRoot/readOnlyRootFilesystem securityContext.
USER node

# Container-level health signal for `docker run`; Kubernetes uses its own probes.
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "require('http').get('http://127.0.0.1:'+(process.env.PORT||8000)+'/healthz',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"

CMD ["node", "src/server.js"]
