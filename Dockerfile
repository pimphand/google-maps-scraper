FROM node:22-bookworm-slim

WORKDIR /app
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
COPY package*.json ./
RUN npm ci && npx playwright install --with-deps chromium
COPY . .
RUN npm run ui:build

ENV HOST=0.0.0.0 PORT=4310
EXPOSE 4310
USER node
CMD ["node", "--env-file-if-exists=.env", "--import", "tsx", "src/dashboard.ts"]
