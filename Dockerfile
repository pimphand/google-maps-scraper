FROM node:22-bookworm-slim

WORKDIR /app
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
COPY --chown=node:node package*.json ./
RUN npm ci
RUN npx playwright install --with-deps chromium && chown -R node:node /ms-playwright
COPY --chown=node:node src ./src
COPY --chown=node:node config ./config
COPY --chown=node:node db ./db
COPY --chown=node:node web ./web
COPY --chown=node:node components.json vite.config.ts tsconfig.json ./
RUN test -f src/dashboard.ts && npm run ui:build

ENV HOST=0.0.0.0 PORT=4310
EXPOSE 4310
USER node
CMD ["node", "--import", "tsx", "src/dashboard.ts"]
