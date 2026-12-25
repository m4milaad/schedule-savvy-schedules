# Acadex package

Runs Acadex on any computer or Linux server with Docker Compose 2.24 or later. No Git, Python or Node.

In an empty folder:

```sh
docker run --rm -v "${PWD}:/out" ghcr.io/m4milaad/acadex
docker compose up -d --wait
```

Open http://127.0.0.1:8093. The first command creates random secrets and test accounts (`campus-accounts.local`). Keep `.env.m2.local`: without it the database and backups cannot be read.

| Task | Command |
| --- | --- |
| Stop, keep the data | `docker compose down` |
| Upgrade | Run both commands above again after `docker pull ghcr.io/m4milaad/acadex` |
| Remove with all data | `docker compose down -v` |
| Open it from your computer when it runs on a server | `ssh -L 8093:127.0.0.1:8093 user@server`, then the address above |

Every service starts again by itself after a server reboot, unless you stopped it.

## Limits

* **Not for the public internet yet.** The application accepts only `localhost`, sends mail only to the bundled test mailbox and uses synthetic accounts. Public hosting needs HTTPS, a real domain, real mail and a first-administrator step.
* Images are for Intel and AMD (`linux/amd64`).
* It needs a server that runs Docker Compose. Kubernetes and serverless container services need their own definitions.
* The project name is `acadex`, the same as the source checkout. Do not run both on one machine.

## Publishing

`.github/workflows/package.yml` runs on every push to `acadex-next-gen`. It builds the images, runs the Django tests, installs the package in an empty folder and signs in. Only then does it publish. Push a tag such as `v7.0.0` to publish that version.
