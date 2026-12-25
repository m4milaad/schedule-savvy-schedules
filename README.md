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

### 🎓 Student Portal
- **AI Chatbot Assistant (NeMoX)**: Get instant answers about admissions, faculty, departments, and university information
- **Exam Schedule & Seating**: View exam dates, venues, and assigned seats with real-time updates
- **Marks & Performance**: Track grades, view detailed performance analytics and trends
- **Course Management**: Enroll in courses, view course details and materials
- **Assignments**: Submit assignments, track deadlines, and view feedback
- **Library**: Browse books, check availability, and manage borrowing
- **Resources**: Access learning materials, notes, and study resources
- **Leave Applications**: Apply for leave and track approval status
- **Notices**: Stay updated with announcements and important information

### 👨‍🏫 Teacher Dashboard
- **AI Chatbot Assistant**: Quick access to university information and faculty contacts
- **Marks Management**: Enter and manage student marks with bulk operations
- **Attendance Tracking**: Record and monitor student attendance
- **Assignment Grading**: Create assignments, review submissions, and provide feedback
- **Resource Sharing**: Upload and manage learning materials for students
- **Notice Board**: Post announcements for students and departments
- **Leave Management**: Review and approve student leave requests
- **Apply Leave**: Submit personal leave applications

### 🏛️ Admin Command Center
- **AI Chatbot Assistant**: Access comprehensive university data and analytics
- **Intelligent Scheduling Engine**: Automated exam timetable generation with constraint satisfaction
- **Conflict Prevention**: Detects and prevents scheduling conflicts automatically
- **Advanced Seating System**: Anti-cheating column-based algorithm for seating arrangements
- **Drag & Drop Interface**: Visual rescheduling with real-time conflict warnings
- **University Data Management**: Complete control over departments, courses, and holidays
- **User Management**: Manage students, teachers, and administrators
- **Bulk Operations**: Excel import/export for efficient data management

### ⚡ Enterprise-Grade Performance
- **AI-Powered Assistant**: Answers from the indexed university pages, with a configurable language model
- **Real-Time Sync**: Updates reach open pages without a refresh, through Django here and Supabase Realtime on the live site
- **Secure Operations**: Row-level security and role-based access control
- **Mobile Native**: Native Android application with Kotlin WebView shell
- **Performance Analytics**: Comprehensive tracking and visualization of academic performance
- **Responsive Design**: Optimized for desktop, tablet, and mobile devices
- **Offline-First**: Service worker caching for reliable offline access

## 🛠 Tech Stack

- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS, shadcn/ui, Framer Motion
- **Backend (live site)**: Supabase (PostgreSQL, Auth, Storage, Real-time, pgvector)
- **Backend (Docker Compose)**: Django, PostgreSQL, Celery, Redis, SeaweedFS, nginx
- **AI/ML**: Python, FastAPI, sentence-transformers, FAISS or pgvector, OpenRouter or Ollama
- **State Management**: TanStack Query (React Query)
- **Utilities**: ExcelJS, jsPDF, Zod, React Hook Form
- **Mobile**: Kotlin + Android WebView shell for native app packaging
- **Scraping**: Playwright, BeautifulSoup4, httpx

## 🏁 Development

You need Docker, Python 3 and Node.js 22.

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
   npm install
   python scripts/migration/start_campus.py
   npm run dev
   ```
   Open http://127.0.0.1:8080.

The source checkout and the Docker package share the project name `acadex`, so do not run both on one machine.

### Build the Supabase version

These commands still build the web and Android apps for Supabase. They need `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in a `.env` file.

```bash
npm run build          # Production build
npm run preview        # Preview build locally
npm run android:copy   # Build + copy web assets into Android project
npm run android:build  # Build release APK
```

## 🏗 Project Structure

- `api`: Django server: accounts, exams, marks, permissions and background jobs
- `compose.*.yaml`, `deploy`: Docker services and their settings
- `backend`: Chatbot server for the live site, and the help search used in Docker
- `docker-bake.hcl`, `.github/workflows/package.yml`: Build and publish the packages
- `src/components/admin`: Admin-specific tabs and management tools
- `src/components/teacher`: Teacher tools (marks, attendance, notices, assignments, resources)
- `src/components/student`: Student views (courses, exams, marks, performance, library, leave)
- `src/utils/scheduleAlgorithm.ts`: Core scheduling logic
- `src/utils/seatingAlgorithm.ts`: Seating distribution logic
- `supabase/migrations`: Database schema and RLS policies for the live site

## 🎯 Core Modules

### 🤖 AI Chatbot Assistant (NeMoX)
- **Intelligent Q&A System**: Answers questions about CUK admissions, faculty, departments, courses, and policies
- **Advanced RAG Pipeline**: Hybrid retrieval (vector + BM25) with cross-encoder reranking
- **Smart Query Processing**: Conversational memory with automatic query rewriting
- **High Accuracy**: 95% accuracy in extracting contact information (emails, phones, names)
- **Comprehensive Knowledge**: 3,500+ chunks from 150+ pages and 300+ PDFs
- **Source Attribution**: Every answer includes clickable source links for verification
- **Real-time Updates**: Skeleton loading UI with streaming response support
- **Multi-role Access**: Available to students, teachers, and administrators

**RAG System Components:**
- **Web Crawler**: Autonomous Playwright crawler for CUK website data
- **Data Pipeline**: PDF/DOCX/XLSX extraction with table preservation
- **Vector Search**: sentence-transformers/all-MiniLM-L6-v2 embeddings
- **Hybrid Retrieval**: Combined semantic + lexical (BM25) search
- **Reranking**: cross-encoder/ms-marco-MiniLM-L-6-v2 for improved relevance
- **LLM Generation**: Set by `MODEL_BACKEND` and `OPENROUTER_MODEL` in `backend/config.py`

📖 **[Crawling and indexing guide →](scripts/README.md)**

### Student Features (Web & Android App)
- Personalized dashboard with all academic information
- Real-time exam schedule and seat assignment notifications
- Comprehensive marks and performance tracking with charts
- Course enrollment and management
- Assignment submission and tracking
- Library book browsing and management
- Resource access for learning materials
- Leave application system
- Notice board for announcements
- Full mobile experience with native Android app

### Teacher Features
- Marks entry and management for assigned courses
- Attendance recording and tracking
- Assignment creation, grading, and feedback
- Resource upload and sharing
- Notice posting for students
- Leave request approval workflow
- Personal leave applications

### Admin Features
- Automated exam scheduling with intelligent algorithms
- Visual seating arrangement with anti-cheating logic
- Department and course management
- User management (students, teachers, admins)
- Holiday and session management
- Bulk data operations via Excel
- System-wide analytics and reporting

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
