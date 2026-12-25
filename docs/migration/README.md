# Acadex • Milestone 1 implementation report

20 December 2026 | codex/acadex-django-compose | reference commit 3105d7a plus the pre-existing uncommitted Docker preview

## Decision

The supplied schema and generated frontend contract agree with the live public table structure. The database is suitable for planning an incremental migration. Production cutover is **not approved**. The existing React and Android apps, Django preview, scheduling algorithms, Supabase policies, production records and Vercel configuration were not changed in this milestone. No application records were read. No production DDL, imports, database writes, credential changes, deployment or release took place.

## Source parity

[Per-table comparison and catalog fingerprints](parity.md) · [Portable schema baseline](baseline.json) · [Read-only catalog query](../../scripts/migration/catalog.sql)

The signed-in CLI ran a single catalog SELECT per snapshot in enforced read-only mode against the project identified by the existing app and link. A preliminary table count established scope. The second snapshot added formatted CHECK expressions. The raw metadata inventory is local only in the ignored docs/migration/private/catalog.json. Keep it private. It lists public relations, ordered keys and FK actions, defaults as fingerprints, indexes, constraint definitions, routine signatures and body fingerprints, trigger bindings and fingerprints, policies, object ACLs, default grants, custom types, extension versions and publications. It contains no application rows or executable function bodies. It is a schema inventory, not a restorable SQL dump. The auth and storage service schemas themselves are outside the public schema scope.

| Evidence | Assessment |
|---|---|
| 34 public tables and 302 columns | Names, normalized base types and nullability agree with both supplied references and generated TypeScript rows. Vector width confirmed as 384. The 14 earlier creation-history gaps now have a structural reference. Historical migrations still cannot be assumed to bootstrap an empty database |
| 140 defaults and 13 CHECK expressions | Expression fingerprints agree with the SQL reference using the server's formatted CHECK expressions |
| 34 primary keys | Ordered columns match, including the four composite keys below |
| 50 foreign keys | All match. 46 public edges also match TypeScript. Four edges point to auth.users.id from profiles.user_id, user_roles.user_id, device_tokens.user_id and ese_results.uploaded_by |
| 114 validated constraints | 34 primary, 50 foreign, 17 unique, 13 checks. Ten composite unique constraints supplement the context SQL. The live catalog is authoritative for omitted keys and delete behavior |
| 70 indexes | All reported ready and valid, including both complete seat allocation unique indexes |
| 95 policies | All policy row fingerprints agree with the Markdown export. RLS enabled on 34 tables. device_tokens has no public policies in this inventory. Policy equality does not establish intended authorization |
| 155 public routines and 51 non-internal public-table triggers | Includes extension routines. Both schedule save body digests match the checked-in SQL accounting for CRLF. Both are invoker functions. Other bodies are inventoried, without a claim of behavioral equivalence |
| 2,076 ACL entries, one custom enum, seven extensions and three publication memberships | Includes default and owner privileges. This is not a count of effective permissions. Group inheritance, external services and endpoint accessibility require separate testing |

**Parity boundary.** This compares source metadata with references. It does not establish parity with a migrated Django database. Real user identities, file contents, row counts, data quality and business totals were deliberately not inspected. No test passed by reading production data.

## Findings requiring decisions

1. **Prioritize access review before expanding access.** The live seat table grants SELECT to anon and authenticated, and a permissive PUBLIC SELECT policy has a true predicate. An own-seat policy cannot narrow an unconditional permissive policy. The metadata indicates potentially unintended access. No data was requested to probe reachability. The broad student modification and seat management policies also lack a visible departmental equality requirement. Have the owner confirm permitted readers, then rehearse changes on an isolated clone and require separate approval for production remediation.
2. **Unique seats do not serialize full plans.** The deployed constraints enforce date + student and date + venue + row + column, all non-null. On both lab servers a second conflicting transaction demonstrably waited for the first and then failed with SQLSTATE 23505. Two independent full replacements starting from an empty date with disjoint seats both committed and produced a union. The existing routine also removes omitted visible rows by date. Proposed future protection is a scoped plan identity, expected revision, transactional lock, stale-write rejection and post-commit notification diff. Department and shared-room boundaries require approval first.
3. **Scheduling rules are frozen.** Automated generation allows one Friday paper and two on other working days, excluding weekends and holidays. Manual movement checks four and exposes overrides. A zero gap falls back to two calendar days. Seating uses the rectangular grid even when joined rows are present. Course rotation allows fallback and does not guarantee diagonal separation. Decide the intended exception policy, semester caps, joined capacity and adjacency rules before changing any algorithm.
4. **Role naming remains unresolved.** app_role has admin, department_admin, student and teacher. The existing UI calls admin Super Admin. Preserve those values and all grant rows. Any additional administrator tier needs a separately approved authority matrix.

## Identity and key strategy

Keep auth.users.id, profiles.id, students.student_id and teachers.teacher_id as separate immutable UUID namespaces, with the original source table and key as provenance. Link profiles via user_id. Preserve student-to-profile convention and verify it during an approved import. The teacher sync convention uses the profile UUID but legacy UI lookups can be by email. A reviewed crosswalk can retain a differing staff UUID. Never merge by email. Preserve inactive, revoked and pending state. Quarantine conflicting, missing, duplicated and multi-role mappings with their original keys. Never promote an account based on metadata or convert an institution role into Django superuser automatically. Future imports must reconcile every source key, including unreachable rows, before activation. Synthetic checks establish mapping behavior only.

| Table | Ordered primary key |
|---|---|
| datesheets | session_id, exam_date, course_id |
| exam_teachers | session_id, venue_id, teacher_id |
| student_courses | student_id, course_id, semester |
| venue_subjects | venue_id, course_id, exam_date |

Preserve each PostgreSQL composite constraint in its existing order. For future ORM mapping, use Django CompositePrimaryKey and typed fields, query by tuple or all named fields and expose explicit DRF serializer fields. Do not accept ambiguous concatenated IDs, partial keys or in-place key mutation. Avoid introducing a synthetic public ID. No incoming public FK targets these four tables in the inventory. [Django's composite key guidance](https://docs.djangoproject.com/en/5.2/topics/composite-primary-key/) documents constraints on relational references and admin registration. Use reviewed database/state migrations for existing tables. The tests establish tuple lookup and explicit serialization only, not automatic ModelSerializer, admin or relationship support.

## Redis decision record • design only

Use separate Redis processes and memory budgets when asynchronous work begins. Logical database numbers share memory pressure and eviction behavior. The preview remains unchanged. Initial sizing below is a staging hypothesis for a 12 GB host.

| Responsibility | Proposed starting policy | Failure behavior |
|---|---|---|
| Derived cache | 256 MiB maxmemory, 384 MiB container, allkeys-lfu, no persistence, 30–120 second jittered TTL | Read PostgreSQL on miss or timeout. Invalidate after commit. Never authorize from a cached response |
| Celery broker | 512 MiB maxmemory, 1 GiB container, noeviction, persistent volume and AOF every second | Apply backpressure on full queue. Keep durable job state and outbox in PostgreSQL, replay idempotently after restart |
| Limits and OTP state | Isolate from evictable data and job traffic. Initially prefer database-backed enforcement for sensitive limits, or a separate bounded noeviction store with short expirations | Fail safely for privileged flows. Never treat eviction as successful verification |

Use separate credentials and networks. Scope cache keys by environment, purpose, department, subject, permission revision, object revision and query. Bypass private caching until scope and invalidation tests pass. Job messages carry opaque job IDs. Monitor broker memory, rejected writes, queue age, retries and lost acknowledgements separately from cache hit rate and evictions. Validate budgets under representative load. Do not share broker eviction settings with cache.

## Proposed contracts, not implemented

- GET /api/v1/me/ returns the authenticated subject's public profile projection, stable profile reference, approved roles, department and status. No hashes, device tokens or other users' records.
- GET /api/v1/departments/ returns only allowed directory fields, with minimal registration choices separated from staff details.
- GET /api/v1/examinations/schedule/ takes validated session and date filters, applies server-side enrollment, teaching or approved department scope and returns stable course, date, slot and venue fields. Seat detail is private. Unknown or suspended identities fail closed. No identity supplied by the browser determines ownership.

## Proposed next milestone

After approval only, establish a versioned DRF foundation, explicit read serializers and permissions, OpenAPI, bounded pagination and a read-only profile and schedule comparison against fixtures. Retain existing routes, UI and authentication authority. First resolve the permissions and full-plan publication decisions. No Milestone 2 endpoints or production changes were implemented.

See [test evidence and reproduction](testing.md).
