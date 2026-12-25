# <img src="./public/CUKLogo.ico" alt="icon" width="25"> Central University of Kashmir - Acadex

> **You are on `acadex-next-gen`**, the version of Acadex that runs on its own Django server in Docker. The [live demo](https://ds-cuk.vercel.app/) is built from `main` and uses Supabase.

> A comprehensive academic management system with exam scheduling, marks management, attendance tracking, assignments, library, and real-time collaboration.

[![Live Demo](https://img.shields.io/badge/demo-live-success)](https://ds-cuk.vercel.app/)
[![Acadex package](https://github.com/m4milaad/schedule-savvy-schedules/actions/workflows/package.yml/badge.svg?branch=acadex-next-gen)](https://github.com/m4milaad/schedule-savvy-schedules/actions/workflows/package.yml)
[![Version](https://img.shields.io/badge/version-7.0.0-blue)]()
[![License](https://img.shields.io/badge/license-MIT-green)]()
[![TypeScript](https://img.shields.io/badge/TypeScript-5.5-blue)]()
[![React](https://img.shields.io/badge/React-18.3-blue)]()

---

## 🐳 Quick Start with Docker

You need Docker with Compose 2.24 or later, on an Intel or AMD machine. No Git, Python or Node.

1. In an **empty folder**, create the setup files, random secrets and test accounts:
   ```sh
   docker run --rm -v "${PWD}:/out" ghcr.io/m4milaad/acadex
   ```
2. Start Acadex:
   ```sh
   docker compose up -d --wait
   ```
3. Open http://127.0.0.1:8093 and sign in with an account from `campus-accounts.local` in that folder. Admin accounts also need a 6-digit code: add their `authenticator` key to any authenticator app.

`docker compose down` stops it and keeps the data. Keep `.env.m2.local` safe: without it the database and backups cannot be read.

> [!WARNING]
> Not ready for the public internet yet. It opens only on the machine it runs on, uses test accounts and sends no real email.

You run only the first package. It downloads the others for you:

| Package | What it does |
| --- | --- |
| [`acadex`](https://github.com/m4milaad/schedule-savvy-schedules/pkgs/container/acadex) | Installer, **the only one you run** |
| [`acadex-web`](https://github.com/m4milaad/schedule-savvy-schedules/pkgs/container/acadex-web) | The website |
| [`acadex-api`](https://github.com/m4milaad/schedule-savvy-schedules/pkgs/container/acadex-api) | Django server and background jobs |
| [`acadex-planner`](https://github.com/m4milaad/schedule-savvy-schedules/pkgs/container/acadex-planner) | Exam timetable planner |
| [`acadex-ai`](https://github.com/m4milaad/schedule-savvy-schedules/pkgs/container/acadex-ai) | Help search for the chatbot |

Each code push to `acadex-next-gen` builds, tests and publishes them. Upgrades, remote servers and limits: [the Acadex package](docs/foundation/package.md).

## 🚀 Overview

CUK Acadex is a complete academic management system for Central University of Kashmir. It provides a unified platform for students, teachers, and administrators to manage all aspects of academic life - from exam scheduling and marks to assignments, library, and performance tracking.


## 🗒️ What's New in v7.0.0

This version is about keeping your account and marks safe, and making Acadex faster.

#### 🔒 Your account is safer
- **Two-step sign-in**: Add a code from an authenticator app on top of your password. Administrators and Heads of Department always need one
- **Recovery codes**: Lost your phone? Use a saved recovery code to get back in
- **Security emails**: Get an email when your account is used in a new browser, your password changes, or someone keeps trying wrong passwords
- **Stronger passwords**: New passwords need at least 15 characters
- **Protection from password guessing**: Too many wrong tries pause sign-in, and the button shows when you can try again

#### 🙈 Your information stays private
- **Only your own results**: Students see only their own marks and their own exam seat
- **Protected files**: Assignment files are stored encrypted and open only for people who are allowed to see them

#### ⚡ Faster
- **Quicker first visit**: The first download is almost 8 times smaller, which helps most on slow mobile data
- **Ready for a full campus**: Tested with data for 40,000 made-up students
- **More live updates**: Marks, notices, assignments and library changes now appear without refreshing the page

#### 🎓 For students
- **See files before you download them**: Open assignments and your own submissions inside Acadex
- **Clear deadlines**: Deadlines follow Indian time, and you can see exactly when you submitted
- **One tap from a notification**: Go straight to the mark, feedback, seat or notice it is about
- **Library requests**: Ask to borrow, renew or return a book online

#### 👨‍🏫 For teachers and Heads of Department
- **Marks are checked before students see them**: Teachers submit marks, and the Head of Department approves them or sends them back with a note
- **Choose the release time**: Publish marks after approval or at a set date and time
- **Save drafts**: Keep unfinished marks private until you are ready
- **New Head of Department page**: All marks waiting for review in one place

#### 🗓️ For exam planners
- **Correct exam dates**: Fixed dates that could be saved one day early
- **Fewer clashes**: BT and BTCS versions of the same course are now checked together
- **No more freezing**: If a timetable is not possible, Acadex tells you within seconds and suggests what to change
- **Stable class lists**: Students cannot join or leave a course after its exam date is published or its marks are submitted

---
## 🗒️ Earlier Changes (v6.0.0 → v6.5.0)

#### 🤖 AI-Powered Chatbot Assistant (NeMoX)
- **Intelligent RAG System**: Hybrid retrieval-augmented generation with Supabase pgvector
- **Advanced AI Model**: Upgraded to Llama 3.3 70B (23x larger, GPT-4 level quality)
- **Context-Aware**: Understands department queries, admission questions, and faculty information
- **Source Citations**: Every answer includes clickable source links for verification

#### 📱 Native Android App (Kotlin)
- **Complete Rewrite**: Migrated from Capacitor to native Kotlin WebView implementation
- **Enhanced Performance**: Faster load times and smoother navigation
- **Improved Security**: Hardened web bootstrap with WebViewAssetLoader
- **Better Offline Support**: Native caching and offline-first architecture
- **APK Signing**: Production-ready signed APK builds
- **Auth Integration**: Seamless authentication flow for Android users

#### 🔄 Routing & Navigation Improvements
- **Simplified Routes**: Clean URL structure (/ for auth, /student-dashboard for students)
- **Android-Optimized**: Fixed auth redirects and deep linking for Android app
- **App URL Helper**: Unified URL handling across web and mobile platforms
- **Better UX**: Improved navigation flow and reduced redirect loops

#### 🛠️ Technical Infrastructure
- **Supabase Integration**: Full pgvector support for semantic search
- **RAG Pipeline**: 3-step data pipeline (scrape → ingest → sync)
- **Python Scraper**: Comprehensive CUK website scraper with Playwright support
- **Query Optimization**: Multi-query retrieval with deduplication
- **Enhanced Embeddings**: sentence-transformers/all-MiniLM-L6-v2 for vector search

#### 🐛 Bug Fixes & Stability
- **TypeScript Improvements**: Fixed type errors and improved type safety
- **Assignment Bug Fixes**: Resolved issues with assignment submissions
- **Sidebar Fixes**: Fixed toggle behavior and mobile sidebar issues
- **Supabase Integration**: Improved Capacitor compatibility
- **Build Optimizations**: Resolved TS build errors and improved compilation

#### 🏷️ Version Milestone
- `v6.5.0` reflects the addition of AI chatbot, native Android app, and comprehensive infrastructure improvements

---
## ✨ Key Features

Items marked 🆕 are new in v7.0.0 and need the Django server on this branch.

### 🎓 Student Portal
- **Exam Schedule & Seating**: See exam dates, venues and your own seat
- **Marks & Performance**: See your released marks, ESE results and progress charts
- **Courses**: Join courses and view their details
- **Assignments**: Hand in work, track deadlines and read feedback. 🆕 Preview files without downloading them
- **Library**: Browse books and see your loans. 🆕 Ask to borrow, renew or return a book
- **Resources, Notices & Leave**: Open study material, read announcements and apply for leave

### 👨‍🏫 Teacher Dashboard
- **Award Roll**: Enter marks one by one or from Excel. 🆕 Save a private draft, then submit it to the Head of Department
- **Attendance**: Record and follow student attendance
- **Assignments**: Create assignments, review submissions and give feedback
- **Resources & Notices**: Share study material and post announcements
- **Leave**: Review student requests and apply for your own leave

### 🧑‍💼 Head of Department Dashboard 🆕
- **Marks Review**: See every award roll that is waiting for approval, with each student's marks
- **Approve or Return**: Approve marks for release, or send them back to the teacher with a reason
- **Release Time**: See when approved marks will reach students

### 🏛️ Admin Command Center
- **Datesheet Generator**: Build an exam timetable that avoids clashes, then drag exams to adjust it
- **Seating**: Create seating plans that keep students of the same paper apart
- **University Data**: Manage schools, departments, courses, teachers, students, venues, sessions and holidays
- **Requests**: 🆕 Department admins handle leave and library requests in one place
- **Administrators & Audit Log**: Manage admin accounts and see who changed what
- **Excel**: Import and export data in bulk

### 🌐 For Everyone
- **AI Assistant (NeMoX)**: Answers questions about admissions, faculty and departments, with links to its sources. For students, teachers and admins
- **Account Safety**: 🆕 Two-step sign-in, recovery codes and security emails
- **Notifications**: Updates reach open pages without a refresh. 🆕 One tap opens the item
- **Phone, Tablet and Desktop**: Works in the browser on any screen size. An Android app is available for the Supabase version

## 🏛 Architecture

Acadex runs as a group of small services in Docker. Only the website is open to users. The database, files and queues sit on private networks.

```mermaid
flowchart TB
  user([Browser]) --> web["Website<br/>React + nginx"]
  web --> edge["Gateway<br/>nginx, request limits"]

  edge --> signin["Sign-in<br/>Django"]
  edge --> api["Main API<br/>Django REST"]
  edge --> live["Live updates<br/>Django"]

  api --> planner["Exam planner<br/>Node.js"]
  api --> ai["Help search<br/>FastAPI"]
  api --> files[("Encrypted files<br/>SeaweedFS")]

  signin --> db[("PostgreSQL 19<br/>row-level security")]
  api --> db
  live --> db
  live --> cache[("Redis cache")]
  api --> cache

  broker[("Redis queue")] --> worker["Background jobs<br/>Celery"]
  worker --> db
  worker --> mail["Test mailbox<br/>Mailpit"]

  db --> backup["Daily encrypted backup"]
  files --> backup
  metrics["Prometheus + Grafana"] -. watch .-> api
```

**What happens when marks are published**
1. The teacher saves a draft and submits it to the Head of Department.
2. The Head of Department approves it or sends it back with a reason.
3. A background job releases approved marks at the chosen time.
4. Each student gets a notification and sees only their own marks.

**Main design choices**
- **Sign-in runs on its own**, so a rush of people signing in does not slow down everyone else.
- **Access is checked twice**: once in Django and again inside PostgreSQL.
- **The AI search never gets student records.** It only knows public university pages.
- **The planner works alone**, with a time limit, so a difficult timetable cannot block the site.

The live site on `main` is different: the React app talks directly to Supabase. The reasons behind this design are in the [architecture decision](docs/architecture/0001-acadex.md).

## 🛠 Tech Stack

| Part | Built with |
| --- | --- |
| Website | React 18, TypeScript, Vite 7, Tailwind CSS, shadcn/ui, Framer Motion, TanStack Query |
| Server | Python 3.13, Django 5.2, Django REST Framework, gunicorn, uvicorn |
| Database | PostgreSQL 19 with pgvector and row-level security |
| Background jobs and cache | Celery, Redis 7 |
| File storage | SeaweedFS (S3-compatible), AES-GCM encryption |
| Security | Argon2id passwords, authenticator codes (TOTP), request limits |
| Exam planner | Node.js 22, sharing its rules with the website |
| AI search in Docker | FastAPI, ONNX Runtime, all-MiniLM-L6-v2, optional local Qwen 2.5 through Ollama |
| Gateway | nginx |
| Monitoring | Prometheus, Alertmanager, Grafana |
| Documents | ExcelJS, jsPDF, PDF.js |
| Packaging | Docker Compose, GitHub Actions, GitHub Packages |
| Tests | Vitest, Testing Library, Django tests, pytest |
| Android app | Kotlin, WebView, Firebase Cloud Messaging for push notifications |
| Live site on `main` | Supabase, Vercel, and a FastAPI chatbot using OpenRouter or Ollama |

## 🏁 Development

You need Docker, Python 3 and Node.js 22. No Supabase account.

1. **Get the code**
   ```bash
   git clone -b acadex-next-gen https://github.com/m4milaad/schedule-savvy-schedules.git
   cd schedule-savvy-schedules
   ```
2. **Build and start everything from source**
   ```bash
   python scripts/migration/start_campus.py --portal
   ```
   Open http://127.0.0.1:8093 and sign in with an account from `campus-accounts.local`.
3. **Or work on the React app with live reload**
   ```bash
   npm ci
   python scripts/migration/start_campus.py
   npm run dev
   ```
   Open http://127.0.0.1:8080. `npm run dev` always uses the local Django server.

**Run the tests**
```bash
npx tsc --noEmit -p tsconfig.app.json   # Types
npm run lint                            # Code style
npm run test:run                        # Website
docker compose run --rm tests           # Django, after step 2 or 3
```

**Useful local pages:** test emails at http://127.0.0.1:8025 and monitoring at http://127.0.0.1:3000. The user is `admin` for both. The passwords are `M2_MAILPIT_PASSWORD` and `M2_GRAFANA_PASSWORD` in `.env.m2.local`.

The source checkout and the Docker package share the project name `acadex`, so do not run both on one machine.

### Build for Supabase

`npm run build` still makes the Supabase version, for the live site and the Android app. The 🆕 features do not work there. Create a `.env` file first:

```env
VITE_SUPABASE_URL=your_url
VITE_SUPABASE_ANON_KEY=your_key
```

```bash
npm ci
npm run build          # Website, into dist/
npm run preview        # Open that build locally
```

The Android commands need Windows, JDK 17 and the Android SDK. To sign a release, copy `android/keystore.properties.example` to `android/keystore.properties` and fill in your own key. Never commit either one.

```bash
npm run android:copy   # Build the website and copy it into the Android project
npm run android:build  # Build the release APK
```

## 🏗 Project Structure

```text
api/                     Django server
  accounts/              People, roles and departments
  identity/              Sign-in, two-step codes, security emails, limits
  examinations/          Courses, sessions, venues and datesheets
  campus/                Marks, assignments, library, leave, seating, files, live updates
  foundation/            Settings, routes, health checks and metrics
src/                     React website
  pages/                 One file per page, including HodDashboard and AccountSecurity
  components/            student/, teacher/, admin/, exam-schedule/ and shared parts
  integrations/django/   Connects the website to Django
  integrations/supabase/ Connects the website to Supabase
  utils/                 Exam timetable and seating rules
deploy/                  Docker images, nginx, planner, backups, monitoring, installer
compose.base.yaml        Database, queues, Django services, backups
compose.campus.yaml      Website, planner, AI search, files, monitoring
compose.package.yaml     Published images for the Docker package
docker-bake.hcl          Builds the five images
.github/workflows/       Tests, and publishing in package.yml
scripts/migration/       Local startup, checks and Android test tools
scripts/load/            Load tests
scripts/*.py             Crawl and index the university website
backend/                 Chatbot for the live site, and the AI search used in Docker
supabase/                Database and functions for the live site
android/                 Android app
docs/                    Guides, decisions and test results
```

How the chatbot collects its answers: [crawling and indexing guide](scripts/README.md).

## 📚 Documentation

- [Docker package](docs/foundation/package.md)
- [Local startup, monitoring and recovery](docs/foundation/campus-operations.md)
- [Setup, verification and release gaps](docs/foundation/react-migration.md)
- [Production readiness](docs/foundation/production-readiness.md)
- [Architecture decision](docs/architecture/0001-acadex.md)
- [Sign-in and identity](docs/foundation/identity.md) and [OpenAPI](docs/foundation/openapi.yaml)
- [Assignment storage, backup recovery and load testing](docs/assignment-storage.md)
- [Compute tuning](docs/performance/compute-tuning.md)

## 👨‍💻 Developers

**Milad Ajaz Bhat** | [Portfolio](https://m4milaad.github.io) | mb4milad.bhattt@gmail.com
**Nimra Wani** | [Portfolio](https://nimrawani.vercel.app/) | nimrawani04@gmail.com

## 📄 License

This project is developed for Central University of Kashmir. Licensed under the MIT License.
