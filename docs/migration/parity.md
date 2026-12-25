# Public schema reconciliation

Source PostgreSQL 17.6. All rows below are catalog counts. No student or business records were queried. FK counts are outgoing. RLS is enabled on all listed tables. Counts include extension-owned public routines and grants.

| Table | Ordered primary key | Columns | FKs | Checks | Unique constraints | Indexes | Triggers | Policies |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| assignment_submissions | id | 10 | 2 | 1 | 1 | 2 | 2 | 3 |
| assignments | id | 11 | 2 | 0 | 0 | 1 | 2 | 3 |
| attendance | id | 9 | 3 | 1 | 1 | 2 | 2 | 3 |
| audit_logs | id | 10 | 0 | 0 | 0 | 4 | 0 | 3 |
| book_issues | id | 11 | 2 | 0 | 0 | 1 | 1 | 2 |
| courses | course_id | 11 | 1 | 0 | 1 | 3 | 2 | 5 |
| datesheets | session_id, exam_date, course_id | 6 | 3 | 0 | 0 | 2 | 2 | 2 |
| departments | dept_id | 5 | 1 | 0 | 0 | 1 | 2 | 3 |
| device_tokens | token | 5 | 1 | 0 | 0 | 2 | 0 | 0 |
| ese_results | id | 14 | 1 | 0 | 0 | 4 | 0 | 5 |
| exam_teachers | session_id, venue_id, teacher_id | 5 | 3 | 0 | 0 | 1 | 1 | 2 |
| holidays | holiday_id | 7 | 0 | 0 | 1 | 3 | 2 | 2 |
| leave_applications | id | 14 | 2 | 3 | 0 | 1 | 2 | 4 |
| library_books | id | 10 | 0 | 0 | 1 | 2 | 1 | 2 |
| notices | id | 15 | 3 | 2 | 0 | 1 | 2 | 3 |
| notifications | notification_id | 5 | 0 | 0 | 0 | 1 | 1 | 2 |
| profiles | id | 12 | 2 | 2 | 1 | 2 | 7 | 7 |
| rag_documents | id | 12 | 0 | 0 | 1 | 4 | 0 | 3 |
| resource_bookmarks | id | 4 | 2 | 0 | 1 | 2 | 0 | 1 |
| resources | id | 16 | 2 | 2 | 0 | 1 | 1 | 3 |
| schools | school_id | 4 | 0 | 0 | 0 | 1 | 2 | 2 |
| seat_assignments | id | 10 | 3 | 0 | 2 | 5 | 2 | 3 |
| sessions | session_id | 6 | 0 | 0 | 0 | 1 | 2 | 2 |
| student_courses | student_id, course_id, semester | 8 | 2 | 0 | 0 | 1 | 1 | 2 |
| student_enrollments | id | 7 | 2 | 0 | 1 | 2 | 3 | 4 |
| student_marks | id | 16 | 3 | 0 | 1 | 2 | 1 | 3 |
| student_notice_reads | id | 4 | 2 | 0 | 1 | 2 | 0 | 1 |
| students | student_id | 12 | 1 | 2 | 2 | 4 | 2 | 5 |
| teacher_courses | id | 5 | 2 | 0 | 1 | 2 | 1 | 2 |
| teachers | teacher_id | 9 | 1 | 0 | 0 | 1 | 2 | 3 |
| user_notifications | id | 8 | 0 | 0 | 0 | 4 | 1 | 4 |
| user_roles | id | 5 | 1 | 0 | 1 | 2 | 1 | 2 |
| venue_subjects | venue_id, course_id, exam_date | 6 | 2 | 0 | 0 | 1 | 1 | 2 |
| venues | venue_id | 10 | 1 | 0 | 0 | 2 | 2 | 2 |

## Extensions

- pg_net 0.19.5 (extensions)
- pg_stat_statements 1.11 (extensions)
- pgcrypto 1.3 (extensions)
- plpgsql 1.0 (pg_catalog)
- supabase_vault 0.3.1 (vault)
- uuid-ossp 1.1 (extensions)
- vector 0.8.0 (public)

## Source inventory fingerprints

Used to detect catalog changes between reviews. A change in a digest requires inspection. These digests do not verify the target database or the behavior of a running application.

| Category | Items | SHA-256 of sorted metadata |
|---|---:|---|
| columns | 302 | fc0b08dbf3ab22e7971c89b9521877876afd017b6783017076442acf0114de76 |
| constraints | 114 | cd8a465f68ede1bdc2ebd0fb6b1d2e4bb5e4fad7a3df2837c5b848306800f0dc |
| extensions | 7 | 8ed0f6560b2684b09a6386ece57750ffd5c4c4ab10be9ada3f20b236916ca3ec |
| grants | 2076 | f2330cbd2997fb8752c460bcd91f0dae623728a7b1b5b6b3ce07beadeb2276a6 |
| indexes | 70 | fde98a23ecfd88260a1ab9b8f5dab67b3cfbf270bfde137594ac262f257e2f33 |
| policies | 95 | d2d17c57fe038086f296f224801e8d7a29f2b2a6323efbb6a180338ca614c199 |
| publications | 3 | 886816394a12e16f740eedb24d5c6539e385215dd0ac1010953133482352ba2b |
| relations | 34 | 6898d898db0c86d3de9f55fd80dff2fd9d03991707c14e1aab07c8bab189ddfb |
| routines | 155 | b2c6248bf946c83785cd28ecb54bb36e1a8136e1498475349d3d64d1556421ef |
| triggers | 51 | fbc4c58f39d259eb72f023d3b1d6584ec36cb1400d6bcd33e6c00dd105099550 |
| types | 1 | b822943ef5ab4c6ef84085f09bb42483e5741763088e56ed5f4a6dd85bf44428 |
