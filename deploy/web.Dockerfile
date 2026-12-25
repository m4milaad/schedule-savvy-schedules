FROM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400 AS source
WORKDIR /app
COPY package*.json ./
RUN HUSKY=0 npm ci --no-audit --no-fund
COPY *.config.* tsconfig*.json index.html ./
COPY src src
FROM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400 AS planner-build
WORKDIR /app
COPY package-lock.json deploy/planner-lock.cjs ./
RUN node planner-lock.cjs && npm ci --ignore-scripts --no-audit --no-fund
COPY src/utils/ src/utils/
COPY deploy/planner.mjs deploy/
RUN ./node_modules/.bin/esbuild deploy/planner.mjs --platform=node --bundle --outfile=planner.cjs
FROM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400 AS planner
# npm is not needed to run and carries its own packages.
RUN apk upgrade --no-cache && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /opt/yarn*
COPY --from=planner-build /app/planner.cjs /
USER node
CMD ["node", "/planner.cjs"]
FROM source AS build
COPY public public
RUN npm run build
# Keep the dashboard loading skeleton without allowing arbitrary inline scripts.
COPY deploy/dashboard-boot.cjs ./
RUN node dashboard-boot.cjs
RUN find dist -type f -size +1k \( -name "*.js" -o -name "*.mjs" -o -name "*.css" -o -name "*.html" -o -name "*.json" -o -name "*.svg" \) -exec gzip -9 -k {} +
FROM nginx:alpine@sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8
RUN apk upgrade --no-cache
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
ARG UPSTREAM=edge
RUN sed -i "s/ api:8000/ ${UPSTREAM}:8000/" /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
