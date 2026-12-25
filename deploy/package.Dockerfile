# Writes a ready-to-run Acadex folder: docker run --rm -v "${PWD}:/out" ghcr.io/m4milaad/acadex
FROM python:3.13-alpine@sha256:2dafa4c95926379dcc636436837cce19e084c7c42cf65f141e011529febca06e
WORKDIR /bundle
COPY compose.base.yaml compose.campus.yaml compose.package.yaml compose.production.yaml ./
COPY deploy/package.compose.yaml compose.yaml
COPY deploy/daily-backup.sh deploy/restore.sh deploy/start-objects.sh deploy/api-nginx.conf deploy/objects-nginx.conf deploy/Caddyfile deploy/production.env deploy/
COPY deploy/monitoring deploy/monitoring
COPY scripts/migration/setup_acadex.py scripts/migration/
COPY deploy/package-install.sh /install.sh
# The folder starts the same build it came from. Run a newer package again to upgrade.
ARG TAG=latest
RUN sed -i "s/ACADEX_TAG:-latest/ACADEX_TAG:-${TAG}/" compose.package.yaml compose.production.yaml
CMD ["sh", "/install.sh"]
