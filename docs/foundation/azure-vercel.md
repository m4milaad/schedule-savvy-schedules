# Acadex on Azure and Vercel

One Linux server on Azure runs everything: the website, Django, Postgres, files and backups. Vercel can host the website in front of it. That part is optional.

```text
Browser ──> Vercel (website) ──/api──> Azure server (Caddy > Django > Postgres, files)
Phone app ──> the same website address
```

Tested on one machine with a local certificate and a test mail server. Azure, Vercel, Firebase, a real mail provider and Let's Encrypt have **not** been tested yet. Try all of it with a few people first.

## 1. The Azure server

1. Create a virtual machine: Ubuntu LTS, Intel or AMD (not ARM), 4 cores, 16 GB memory and a 128 GB disk is a fair start.
2. In its network rules, open ports **80** and **443** to everyone, and **22** only to your own address. Open nothing else.
3. Point a name such as `api.acadex.example.org` to the server. Without Vercel, use the address people will open.
4. Install [Docker Engine with Compose](https://docs.docker.com/engine/install/ubuntu/). Then, in an empty folder:

```sh
docker run --rm -v "${PWD}:/out" -e ACADEX_DOMAIN=api.acadex.example.org ghcr.io/m4milaad/acadex
nano .env          # mail settings are required; the rest is explained in the file
docker compose up -d --wait
docker compose exec backend python manage.py first_admin
```

Caddy gets the HTTPS certificate by itself. No test accounts are created.

**Copy `.env.m2.local` to a safe place that is not this server.** Backups cannot be opened without it.

## 2. A second copy of the backups

1. Create an Azure storage account in another region, with a private container.
2. Create a shared access signature (SAS) for that container with the **Create** permission only. The server can then add backups but never change or delete them.
3. Put the container address with its signature in `OFFSITE_SAS_URL` in `.env`, then run `docker compose up -d --wait`.
4. Add a lifecycle rule that deletes blobs starting with `acadex-` after the time you choose. Do not put it on `objects/`: newer backups still need those files.

`docker compose ps` shows `offsite` as unhealthy when no copy has arrived for 26 hours. The signature has an end date, so note when to renew it.

### Getting the data back

On a new server, in an empty folder:

1. Copy your saved `.env.m2.local` and `.env` into the folder, then run the installer from step 1.
2. Download the whole backup container into a folder called `backups`.
3. Run `bash deploy/restore.sh ./backups`, then `docker compose up -d --wait`.

Try this once before you need it.

## 3. The website on Vercel (optional)

1. Import the repository and choose the `acadex-next-gen` branch. [vercel.json](../../vercel.json) sets the rest.
2. Add two environment variables in Vercel:

| Name | Value |
| --- | --- |
| `ACADEX_API_HOST` | The server's name, such as `api.acadex.example.org` |
| `ACADEX_PROXY_SECRET` | `M2_PROXY_SECRET` from `.env.m2.local`. Mark it as sensitive |

3. On the server, set `ACADEX_SITE_URL` in `.env` to the Vercel address and run `docker compose up -d --wait`.

The secret lets the server trust the visitor address that Vercel passes on. Without it, everyone would share one request limit.

Check these first, because Vercel sits between people and the server: live updates stay open, a large file uploads, and two people on different networks do not share a request limit. If one fails, use the server's own website: set `ACADEX_SITE_URL` back to its address.

## 4. Phone notifications and the Android app

1. In Firebase, create a service account key. Paste the whole JSON file into `FCM_SERVICE_ACCOUNT` in `.env` and restart.
2. Put `google-services.json` from the same Firebase project in `android/app/`.
3. Build the app with the address people open:

```sh
cd android
./gradlew assembleRelease -PacadexUrl=https://acadex.example.org
```

The app shows the live website, so website changes need no new app.
