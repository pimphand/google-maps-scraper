FROM node:22-bookworm-slim

WORKDIR /app
COPY package*.json ./
RUN npm ci && npx playwright install --with-deps chromium
COPY src ./src
COPY config ./config
COPY db ./db
COPY web ./web
COPY components.json vite.config.ts tsconfig.json ./
RUN test -f src/dashboard.ts && npm run ui:build

ENV HOST=0.0.0.0 PORT=4310
EXPOSE 4310
USER node
CMD ["node", "--env-file-if-exists=.env", "--import", "tsx", "src/dashboard.ts"]
