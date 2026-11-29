FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/arena-sdk/package.json packages/arena-sdk/
COPY packages/client-sdk/package.json packages/client-sdk/
COPY packages/console/package.json packages/console/
COPY packages/engine/package.json packages/engine/
RUN npm ci --ignore-scripts
COPY packages/arena-sdk/index.ts packages/arena-sdk/
COPY packages/client-sdk/index.ts packages/client-sdk/
COPY packages/console/index.html packages/console/
COPY packages/console/src/*.jsx packages/console/src/*.mjs packages/console/src/*.css packages/console/src/
COPY packages/engine/src/*.ts packages/engine/src/
COPY arenas/example/manifest.json arenas/example/openapi.yaml arenas/example/
COPY arenas/example/database/*.json arenas/example/database/
COPY arenas/example/functions/*.mjs arenas/example/functions/
RUN npm run build
ENV BIND_ADDRESS=0.0.0.0
EXPOSE 3000 8080
USER node
CMD ["npm","start"]
