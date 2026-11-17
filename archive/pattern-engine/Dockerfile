FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY THIRD-PARTY-NOTICES.txt ./
COPY studio ./studio
COPY scripts ./scripts
COPY web ./web
COPY tests ./tests
RUN npm run build

FROM node:24-alpine
WORKDIR /app
ENV PORT=8000 NODE_ENV=production
COPY --from=build --chown=node:node /app/dist/worker.mjs ./dist/worker.mjs
COPY --from=build --chown=node:node /app/scripts/serve.mjs ./scripts/serve.mjs
USER node
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD node -e "fetch('http://127.0.0.1:8000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "scripts/serve.mjs"]
