# Implementation status

## M2 — Task Core

[GitHub milestone](https://github.com/zeddlabs/taskflow/milestone/3). All eight M0 issues and all eleven M1 issues are closed. The owner merged the final M1 delivery in [PR #56](https://github.com/zeddlabs/taskflow/pull/56).

- [#57 Persist tenant-scoped tasks and allocate project numbers atomically](https://github.com/zeddlabs/taskflow/issues/57) — [DONE](https://github.com/zeddlabs/taskflow/pull/65). Depends on #41, #42.
- [#58 Create and read authorized tasks with creation activity](https://github.com/zeddlabs/taskflow/issues/58) — [DONE](https://github.com/zeddlabs/taskflow/pull/66). Depends on #57.
- [#59 Apply conditional task edits and soft deletion with activity and audit](https://github.com/zeddlabs/taskflow/issues/59) — [DONE](https://github.com/zeddlabs/taskflow/pull/67). Depends on #58.
- [#60 List and search visible project tasks with stable cursors](https://github.com/zeddlabs/taskflow/issues/60) — [DONE](https://github.com/zeddlabs/taskflow/pull/68). Depends on #58.
- [#61 Implement task comments and task-scoped activity reads](https://github.com/zeddlabs/taskflow/issues/61) — IN_PROGRESS. Depends on #58, #59.
- [#62 Build project task list, filters and task creation](https://github.com/zeddlabs/taskflow/issues/62) — TODO. Depends on #58, #60.
- [#63 Build task detail, editing, conflict recovery and discussion](https://github.com/zeddlabs/taskflow/issues/63) — TODO. Depends on #59, #61, #62.
- [#64 Verify the Task Core release gate across tenants and concurrent sessions](https://github.com/zeddlabs/taskflow/issues/64) — TODO. Depends on #63.

Issue #57 adds the task table and a transaction-scoped allocator. On disposable PostgreSQL, twelve concurrent inserts committed numbers 1–12 in one project. A second project began at 1. After rejected inserts, the first project's next committed number was 13. All twelve database tests passed after applying the seven migrations and running the seed.

Issue #58 adds project-scoped creation and authorized task detail reads. Creation stores the task and its CREATED activity with its number allocation. Both responses expose the current version through a quoted ETag. Conditional updates belong to #59.

Local checks for #58 passed eight migrations and seed, API lint/typecheck/build, smoke and eight HTTP contracts, twelve database tests, thirty-seven API integration tests, the web production build and fifteen Chromium regressions. Six concurrent authenticated creates committed distinct numbers and matching events. A rejected activity insert rolled back both the task and the counter.

Issue #59 adds conditional PATCH and DELETE on `/api/v1/tasks/:tid`. Send the quoted version from the last ETag in `If-Match`. A missing header returns 428. A stale version returns 412 with `TASK_VERSION_CONFLICT`. On success, PATCH returns the updated task and DELETE returns 204. Both return the new ETag. Task edits and their activity commit together. Project managers can soft-delete a task, which also records the request ID in the audit log and hides the task from subsequent reads.

Issue #60 exposes `GET /api/v1/projects/:pid/tasks`. Use `q` for a case-insensitive literal title substring or an exact task key. Combine `statusId`, `priority`, `assigneeId`, and inclusive `dueFrom` / `dueTo` timestamps with explicit time zones. The default order is `updatedAt_desc`; both `updatedAt` and `number` accept `_asc` and `_desc`. Pages contain up to `limit` active tasks (default 25, maximum 100) plus `pageInfo`. Pass `nextCursor` as `cursor` with the same filters and order. Each page reads current authorized data. Edits between requests can move a task in update-time order.

On disposable PostgreSQL with 5,000 synthetic tasks, `EXPLAIN (ANALYZE, BUFFERS)` used the new project/update-time/ID index for the default first page. It returned 26 rows (25 plus lookahead) with five shared buffer hits.

Issue #61 adds plain-text task discussion. Project readers can page through `GET /tasks/:tid/comments` and `GET /tasks/:tid/activities` under `/api/v1`, oldest first by creation time and ID. Both accept `limit` (default 25, maximum 100) and a signed `cursor`. Contributors can post `{ "content": "..." }` to the comments collection. Only authors who retain contribution permission can PATCH or DELETE `/comments/:cid`. Deleted comments disappear from the collection. A comment mutation and its activity commit together. Edits and deletions also write a separate audit record. Task versions track task field changes independently of discussion.

## M1 — Tenant Core

[Milestone](https://github.com/zeddlabs/taskflow/milestone/2). The public authentication redesign [#33](https://github.com/zeddlabs/taskflow/issues/33) was merged in [#34](https://github.com/zeddlabs/taskflow/pull/34). All eight M0 issues are closed. The following order keeps each delivery independently reviewable.

| Issue                                                                                                                  | Dependencies | Snapshot                                             |
| ---------------------------------------------------------------------------------------------------------------------- | ------------ | ---------------------------------------------------- |
| [#35 List and read workspaces through current membership](https://github.com/zeddlabs/taskflow/issues/35)              | #7, #8       | [DONE](https://github.com/zeddlabs/taskflow/pull/46) |
| [#36 Create workspaces with an owner and transactional audit](https://github.com/zeddlabs/taskflow/issues/36)          | #35          | [DONE](https://github.com/zeddlabs/taskflow/pull/47) |
| [#37 Enforce workspace policies, settings and archival](https://github.com/zeddlabs/taskflow/issues/37)                | #36          | [DONE](https://github.com/zeddlabs/taskflow/pull/48) |
| [#38 Manage workspace members and transfer ownership](https://github.com/zeddlabs/taskflow/issues/38)                  | #37          | [DONE](https://github.com/zeddlabs/taskflow/pull/49) |
| [#39 Verify account email for invitation acceptance](https://github.com/zeddlabs/taskflow/issues/39)                   | #36          | [DONE](https://github.com/zeddlabs/taskflow/pull/50) |
| [#40 Issue, resend, revoke and accept workspace invitations](https://github.com/zeddlabs/taskflow/issues/40)           | #38, #39     | [DONE](https://github.com/zeddlabs/taskflow/pull/51) |
| [#41 Create and read visibility-scoped projects with default statuses](https://github.com/zeddlabs/taskflow/issues/41) | #37          | [DONE](https://github.com/zeddlabs/taskflow/pull/52) |
| [#42 Manage project lifecycle and project memberships](https://github.com/zeddlabs/taskflow/issues/42)                 | #38, #41     | [DONE](https://github.com/zeddlabs/taskflow/pull/53) |
| [#43 Build workspace onboarding, switcher and settings](https://github.com/zeddlabs/taskflow/issues/43)                | #37          | [DONE](https://github.com/zeddlabs/taskflow/pull/54) |
| [#44 Build member, ownership and invitation flows](https://github.com/zeddlabs/taskflow/issues/44)                     | #40, #43     | [DONE](https://github.com/zeddlabs/taskflow/pull/55) |
| [#45 Build project directory, settings and access management](https://github.com/zeddlabs/taskflow/issues/45)          | #42, #43     | [DONE](https://github.com/zeddlabs/taskflow/pull/56) |

Issue #35 provides two cookie-authenticated GET routes under `/api/v1/workspaces`. The collection accepts `limit` (1–100, default 25), `sort=id_asc` and an actor-bound cursor. Each summary contains id, name, slug and the caller's membership role. Lists exclude archived tenants. Unavailable details return 404. Both reads reuse the M0 tables. Membership and archive filters are evaluated in the database on every read.

Local validation for #35 passed API lint, typecheck, production build, smoke and eight HTTP contract tests, four PostgreSQL constraint tests, twelve API integration tests and ten Chromium regression tests. Prisma validated the existing schema and applied both migrations on a disposable database. See [local database test setup](ISSUES.md).

Issue #36 adds atomic workspace creation and the tenant audit table. Local verification passed Prisma validation, three migrations on disposable PostgreSQL, API lint/typecheck/build, smoke and eight HTTP contract tests, five database tests, thirteen integration tests and ten Chromium regression tests.

Issue #37 adds owner/admin workspace settings and owner-only archival. Both mutations record an audit event in the same database transaction. The settings interface is tracked in #43.

Local verification for #37 passed API lint, typecheck, production build, one smoke test, eight HTTP contract tests, six PostgreSQL tests, fourteen API integration tests and ten Chromium regression tests. Prisma validated the schema and applied all three existing migrations to a clean test database.

Issue #38 adds the member directory, role updates, removal and atomic ownership transfer. The existing tables support all four routes. The frontend is tracked in #44.

Local validation for #38 passed API lint, typecheck, build, one smoke/OpenAPI test, eight HTTP contract tests, seven PostgreSQL tests, eighteen API integration tests and ten Chromium regression tests. Coverage includes concurrent ownership transfers, concurrent removal and transfer, rollback on audit failure, profile minimization and tenant-specific revocation. Prisma validated the schema and applied all three existing migrations to a clean test database.

Issue #39 adds authenticated email verification by code in Account, with resend, a replaceable SMTP adapter and a per-account verification challenge. Four migrations applied on a clean database. Local API and web lint, typecheck and production builds passed, along with two smoke tests, eight HTTP contracts, eight PostgreSQL tests, twenty API integration tests and eleven Chromium tests. The production adapter also delivered a test message to a loopback SMTP capture server. [Desktop](review/issue-39/verify-1360.png), [tablet](review/issue-39/verify-768.png) and [mobile](review/issue-39/verify-320.png) captures show the final code-entry state.

Issue #40 adds the invitation API, including pending invitation lists, token rotation, revocation and verified-email acceptance. The member-facing UI is tracked in #44. Local API lint, typecheck, build, one smoke/OpenAPI test, eight HTTP contract tests, nine PostgreSQL tests, twenty-five API integration tests and eleven Chromium regression tests passed. All five migrations and the seed ran on a clean PostgreSQL database.

Issue #41 adds project creation, a paginated workspace project directory, project detail and ordered status reads. Local verification passed formatting, API lint, typecheck and production build. All six migrations and the seed ran on disposable PostgreSQL. One smoke/OpenAPI test, eight HTTP contract tests, ten database tests, twenty-nine API integration tests and eleven Chromium regressions passed. Project management screens are tracked in #45.

Issue #42 adds six project settings, archive and membership operations on the existing schema. Local validation passed Prettier, API lint, typecheck and production build. All six migrations and the seed ran on disposable PostgreSQL. One smoke/OpenAPI test, eight HTTP contracts, eleven database tests, thirty-three API integration tests and eleven Chromium regressions passed. Project management UI is tracked in #45.

Issue #43 adds workspace onboarding from Overview, a tenant switcher, workspace settings and owner-confirmed archival. Verification passed web lint, typecheck, production build, the web smoke test, 33 API integration tests and 13 Chromium tests. The two-tab renewal test passed three additional runs. The Impeccable review led to an explicit keyboard switching action and unique workspace addresses. Review captures include [onboarding](review/issue-43/onboarding.png) and settings at [desktop](review/issue-43/settings-1360.png), [tablet](review/issue-43/settings-768.png) and [phone](review/issue-43/settings-320.png) widths.

Issue #44 connects the Members page to membership, ownership and invitation operations. Managers can review pending invitations below the roster. Invited users return to Account after authentication, verify their email and paste the token there. The database schema and API contracts are unchanged.

Local validation passed API and web lint, typecheck, production builds and smoke tests, eight HTTP contract tests, eleven PostgreSQL tests, thirty-three API integration tests and fourteen Chromium tests. The two-user browser test covers token rotation, role changes, ownership transfer, removal and stale access. Review the invitation form at [desktop](review/issue-44/members-1360.png), [tablet](review/issue-44/members-768.png) and [phone](review/issue-44/members-320.png) widths.

Issue #45 connects each workspace to its visible projects. Project detail shows the workflow and explicit roles. Managers can edit settings, archive a project, and grant or revoke access. Review evidence includes [desktop](review/issue-45/project-1360.png), [tablet](review/issue-45/project-768.png) and [phone](review/issue-45/project-320.png) captures.

Local verification for #45 passed API and web lint, typecheck and production builds, two smoke tests, eight HTTP contract tests, eleven database tests, thirty-three integration tests and fifteen Chromium tests. Prisma validated and applied all six migrations to disposable PostgreSQL. The browser suite exercises workspace switching, private access grants, role changes, revocation, archival and keyboard focus. The [workspace Overview](review/issue-45/workspace-projects.png) includes the project directory.

## Foundation and post-M0 history

The post-M0 [design system baseline (#17)](https://github.com/zeddlabs/taskflow/issues/17) is [DONE](https://github.com/zeddlabs/taskflow/pull/18).

The post-M0 [control contrast improvement (#19)](https://github.com/zeddlabs/taskflow/issues/19) is [DONE](https://github.com/zeddlabs/taskflow/pull/25).

The post-M0 [dashboard text reflow improvement (#20)](https://github.com/zeddlabs/taskflow/issues/20) is [DONE](https://github.com/zeddlabs/taskflow/pull/26).

The post-M0 [dashboard font loading improvement (#21)](https://github.com/zeddlabs/taskflow/issues/21) is [DONE](https://github.com/zeddlabs/taskflow/pull/27).

The post-M0 [sign-in guidance after session loss (#22)](https://github.com/zeddlabs/taskflow/issues/22) is [DONE](https://github.com/zeddlabs/taskflow/pull/28).

The post-M0 [mobile header touch target improvement (#23)](https://github.com/zeddlabs/taskflow/issues/23) is [DONE](https://github.com/zeddlabs/taskflow/pull/29).

The post-M0 [design metadata update (#24)](https://github.com/zeddlabs/taskflow/issues/24) is [DONE](https://github.com/zeddlabs/taskflow/pull/30).

The post-M0 [Cove dashboard redesign (#31)](https://github.com/zeddlabs/taskflow/issues/31) is [DONE](https://github.com/zeddlabs/taskflow/pull/32).

[M0 — Foundation](https://github.com/zeddlabs/taskflow/milestone/1) covers a runnable local stack, the authentication flow, a responsive web shell and pull-request quality checks. GitHub tracks issue closure and owner merges.

| Issue                                                                                           | Dependencies | Status                                               |
| ----------------------------------------------------------------------------------------------- | ------------ | ---------------------------------------------------- |
| [#1 Initialize the monorepo](https://github.com/zeddlabs/taskflow/issues/1)                     | None         | [DONE](https://github.com/zeddlabs/taskflow/pull/9)  |
| [#2 Local PostgreSQL](https://github.com/zeddlabs/taskflow/issues/2)                            | #1           | [DONE](https://github.com/zeddlabs/taskflow/pull/10) |
| [#3 Prisma models, migrations and seed](https://github.com/zeddlabs/taskflow/issues/3)          | #2           | [DONE](https://github.com/zeddlabs/taskflow/pull/11) |
| [#4 NestJS request and error handling](https://github.com/zeddlabs/taskflow/issues/4)           | #1           | [DONE](https://github.com/zeddlabs/taskflow/pull/12) |
| [#5 Registration, login and profile](https://github.com/zeddlabs/taskflow/issues/5)             | #3, #4       | [DONE](https://github.com/zeddlabs/taskflow/pull/13) |
| [#6 Refresh, logout and CSRF](https://github.com/zeddlabs/taskflow/issues/6)                    | #5           | [DONE](https://github.com/zeddlabs/taskflow/pull/14) |
| [#7 Browser authentication and responsive shell](https://github.com/zeddlabs/taskflow/issues/7) | #6           | [DONE](https://github.com/zeddlabs/taskflow/pull/15) |
| [#8 M0 CI quality gates](https://github.com/zeddlabs/taskflow/issues/8)                         | #7           | [DONE](https://github.com/zeddlabs/taskflow/pull/16) |

TDD §16.1 items 001–006 correspond to the first six M0 issues. Items 007–010 belong to M1 and 011–012 to M2. Item 013 goes to M3. Item 014 splits comments into M2 and personal views and summary into M3. Item 015 spans milestones, with foundation CI and auth smoke in M0 and the complete P0 demonstration, API docs and deployment gate in M3.
