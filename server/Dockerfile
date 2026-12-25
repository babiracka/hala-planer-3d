# Budowany z głównego katalogu repozytorium: serwer używa kilku plików gry (src/)
FROM node:22-alpine AS build
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json /app/
COPY src /app/src
COPY server /app/server
RUN npm run build

FROM node:22-alpine
WORKDIR /app
COPY --from=build /app/server/dist ./dist
COPY --from=build /app/server/package.json ./
# Stałe hale i konta graczy: wolumen z docker-compose.yml przejmuje właściciela tego katalogu
RUN mkdir /halls /accounts && chown node:node /halls /accounts
ENV HALL_DIR=/halls ACCOUNT_DIR=/accounts
USER node
EXPOSE 8787
CMD ["node", "dist/index.js"]
