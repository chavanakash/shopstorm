FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --no-audit --no-fund

FROM deps AS test
COPY . .
RUN npm test && touch /tests-passed

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
# Copying the marker makes the image depend on passing tests.
COPY --from=test /tests-passed /tests-passed
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
USER 1000
EXPOSE 8080
CMD ["node", "src/server.js"]
