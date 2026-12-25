FROM node:22-alpine AS source
WORKDIR /app
COPY package*.json ./
RUN HUSKY=0 npm ci --no-audit --no-fund
COPY *.config.* tsconfig*.json index.html ./
COPY src src
FROM node:22-alpine AS planner-build
WORKDIR /app
COPY package-lock.json deploy/planner-lock.cjs ./
RUN node planner-lock.cjs && npm ci --ignore-scripts --no-audit --no-fund
COPY src/utils/ src/utils/
COPY deploy/planner.mjs deploy/
RUN ./node_modules/.bin/esbuild deploy/planner.mjs --platform=node --bundle --outfile=planner.cjs
FROM node:22-alpine AS planner
COPY --from=planner-build /app/planner.cjs /
USER node
CMD ["node", "/planner.cjs"]
FROM source AS build
COPY public public
ARG PORTAL=django
RUN VITE_ACADEX_BACKEND=$PORTAL npm run build
# Keep the dashboard loading skeleton without allowing arbitrary inline scripts.
COPY deploy/dashboard-boot.cjs ./
RUN node dashboard-boot.cjs
FROM nginx:alpine
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
ARG UPSTREAM=api
RUN sed -i "s/ api:8000/ ${UPSTREAM}:8000/" /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
