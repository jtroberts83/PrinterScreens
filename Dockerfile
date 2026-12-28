# Printer Screens, headless (no Windows app): the screen server and the web page. See docs/docker.md.
FROM node:22-slim

ENV NODE_ENV=production \
    PS_DATA=/data \
    PS_WEB_PORT=8080

WORKDIR /app

# only the runtime dependencies (ws, jpeg-js), from the lockfile
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

# only what runs: no Electron app, firmware sources, tools or tests
COPY lib/ ./lib/
COPY monitor/ ./monitor/
COPY ui/ ./ui/
COPY firmware/ ./firmware/
COPY server/ ./server/
COPY LICENSE ./

RUN mkdir -p /data && chown node:node /data
USER node

VOLUME /data
# 8080: the web page; 47865: where the screens connect
EXPOSE 8080 47865

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PS_WEB_PORT||8080)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

STOPSIGNAL SIGTERM
CMD ["node", "server/headless.js"]
