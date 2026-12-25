# Milestone 1 • Verification and reproduction

## Recorded local results

| Check | Result |
|---|---|
| Supplied SQL and Markdown vs generated TypeScript | Pass for typed schema, see [parity](parity.md) |
| Live public catalog vs supplied references | Pass for all comparisons in reconcile.py. No production row queries |
| Offline Python baseline tests | 5 passed |
| Synthetic PostgreSQL 17.12 lab | 7 passed |
| Synthetic PostgreSQL 19.0 lab | 7 passed |
| React Vitest | 43 passed across 9 files on final default run |
| TypeScript and ESLint for the changed tests | TypeScript project check passed. Changed tests passed lint |
| Vite builds | Existing React app and Django preview built separately with synthetic configuration outside dist |
| Earlier Django preview, offline SQLite settings | 5 passed, one PostgreSQL-specific exclusion test skipped in SQLite |
| Android, physical device, ARM64 and end-to-end production parity | Not verified. Configured local Android SDK unavailable. No Android changes |
| Cloud automation | Local equivalent checks run. GitHub Actions workflow added but not dispatched |

Initial parallel Vitest runs exceeded the 5-second render test timeout when importing large dashboard modules. The two dashboard smoke tests now import in setup after mock initialization. Render assertions and timeouts are unchanged. No shipping component was modified. The existing PDF library printed a legacy-build warning. Cold Vite builds also emitted bundler warnings.

### What the lab demonstrates

The isolated profiles use only a private Docker network, no host ports, a temporary PostgreSQL data directory and synthetic IDs. The lab loads the save_seating definition from the reviewed repository migration, never SQL supplied by a user or returned by a catalog query. It runs with a minimal seat table reproducing the two verified non-null unique keys. Real notification triggers, storage, RLS, students, provider integrations and the rest of the schema are absent. A successful test recording a competing-plan merge means that the issue was reproduced, not fixed.

1. The read-only inventory statement runs, pgvector accepts a 384-dimensional cosine HNSW index, and btree_gist accepts a UUID/time-range exclusion.
2. All four actual composite PK shapes support creation, tuple lookup and explicit DRF serialization and validation. Tested Django 5.2.20, DRF 3.17.2 and psycopg 3.3.10. No blanket claim for generic DRF routers, automatic update paths or Django admin.
3. Two concurrent disjoint plans for one date merge. This needs a policy decision.
4. Two students competing for one seat block and conflict.
5. One student competing for different seats blocks and conflicts.
6. A replayed seat swap preserves assignments and an invalid replacement rolls back.
7. Two synthetic imports preserve seven identity mappings, distinct teacher identifiers, course enrollment and schedule visibility. Wrong student, pending, wrong department, revoked and unknown actors receive no fixture rows. This tests a proposed projection, not production RLS.

Local images used pgvector 1.0.0 with btree_gist 1.7 on PG17 and 1.9 on PG19. The source uses PostgreSQL 17.6 with pgvector 0.8.0. This is preliminary compatibility evidence. Check extension upgrades, exact target image digests, service replacements, architecture, restore and load separately before selecting a target.

## Repeat offline checks

From the repository root use Python 3.10+, installed npm dependencies and Docker Compose. The migration workflow requires the existing api/Dockerfile and api/requirements.txt preview files. Retain those in the change set before publishing any branch.

~~~powershell
python scripts/migration/baseline.py
python -m unittest discover -s scripts/migration -v
npm run test:run
node_modules/.bin/tsc.cmd -p tsconfig.app.json --noEmit
$env:M1_PG_TAG='pg17'
docker compose -p acadex-m1-pg17 -f scripts/migration/compose.yaml up --build --force-recreate --exit-code-from verify
$env:M1_PG_TAG='pg19'
docker compose -p acadex-m1-pg19 -f scripts/migration/compose.yaml up --build --force-recreate --exit-code-from verify
~~~

The database log will contain expected duplicate-key errors. The verifier must exit zero. The disposable test server uses trust authentication only on the isolated network. Never publish its ports or reuse that setting outside this lab.

## Repeat source assessment

Use the original context files outside Git. The extractor is constrained to their format. It does not execute or replay them. The default local check requires no production connection.

~~~powershell
python scripts/migration/baseline.py --exports $sqlReference $markdownReference
python scripts/migration/reconcile.py
python scripts/migration/report.py
~~~

For a reviewed refresh only, verify the target reference independently and use a signed-in CLI supporting enforced read-only mode. Keep the raw response in the ignored private folder. Do not add production credentials to CI. PowerShell 7 example follows.

~~~powershell
$folder = 'docs/migration/private'
New-Item -ItemType Directory -Force $folder | Out-Null
$raw = supabase db query --remote=$projectRef --read-only --file scripts/migration/catalog.sql -o json
if ($LASTEXITCODE -ne 0) { throw 'Read-only catalog query failed' }
$inventory = ($raw | ConvertFrom-Json).rows[0].inventory
if (!$inventory.columns) { throw 'Incomplete catalog' }
$inventory | ConvertTo-Json -Depth 30 | Set-Content "$folder/candidate.json" -Encoding utf8
python scripts/migration/reconcile.py "$folder/candidate.json"
~~~

Review discrepancies before replacing any reference. Never deploy a generated diff. Use baseline.py --exports with --candidate and a new private path to review future export changes. The current catalog contains only schema metadata. Restrict access to policy and grant details.

## Changed artifacts

- scripts/migration contains the non-executing export parser, catalog query, comparison and report generator, identity mapping and tests, and isolated Compose/ORM probes.
- docs/migration holds the portable contract, per-table summary, implementation report, test record and ignore rule for private material.
- src/utils/__tests__ records Friday and holiday behavior, zero gap fallback and joined-row overflow. src/__tests__/integration adjusts test setup only.
- .github/workflows/migration-baseline.yml runs the offline checks on PostgreSQL 17 and 19 for relevant pull requests or manual runs. No production credentials or deployment steps.
