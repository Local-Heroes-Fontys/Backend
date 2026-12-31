# CLAUDE.md

Context for Claude Code (and new team members) working in this repository. Read this first; the
`docs/` folder has the detail. Keep the **Status** section up to date when a feature is merged.

## What Local Heroes is

Local Heroes helps **parents in Eindhoven find a sports activity for their child**: discover sports
and clubs nearby, see what an activity really costs, and find financial help when the costs are a
barrier (the frontend's tagline: _"Sport ontdekken. Kosten bekijken. Hulp vinden."_). Browsing works
without an account.

Three kinds of users have accounts (see `docs/auth.md`):

- **Parents** sign up (optionally with a name and phone for clubs), add their children (birth year
  and month, optional name and favourite sports), save activities per child, show interest in
  activities and do the Jeugdfonds eligibility questionnaire. Visitors without an account see a
  preview of two activities.
- **Club representatives** get an account from an administrator and manage their club's details,
  activities and costs, and follow up on interests.
- **Administrators** create club accounts, approve or reject new and changed activities (a changed
  one is hidden until re-approved), block parents or whole clubs when needed and manage the funds.
  Clubs edit their own details without review.

This repo is the **REST API**. The React + Vite frontend lives in the sibling repo
`../Frontend` (organisation `Local-Heroes-Fontys` on GitHub). It is a Fontys group project, so
several developers work here, some new to the stack: **consistency with the existing features
matters more than clever code.**

## Status

Last updated: 31 Dec 2026. `dev` is the stable branch; feature branches are compared against it.

- **Done (on `dev`):**
  - Project setup: Express 5 + TypeScript, Prisma 7 + MySQL 8.4 in Docker, Zod, Vitest, ESLint,
    Prettier, Postman collections (`postman/`).
  - Sports: `GET /api/sports` (managed by administrators since the review branch, see below).
  - Activities (the reference feature): public list with filters and pagination, CRUD for club
    representatives, cost items, DB CHECK constraints. See `docs/activities.md`.
  - Clubs and representatives: list/get, approval status. See `docs/clubs.md`.
  - Children and saved activities per child. See `docs/parents-and-children.md`.
  - Shared password hashing (scrypt) in `password.service.ts`.
  - Administrators: review (approve/reject) clubs and activities under `/api/admin`; parents only
    see approved activities of approved clubs. See `docs/admin.md`.
  - Schema aligned with the stakeholder ERD (Dec 2026): activities have 1+ weekly time slots
    (`activity_schedules`), `setting` → `locationType`, cost type is free text, frequency is
    `ONE_TIME`/`MONTHLY`/`YEARLY`. Times stay `"HH:mm"` text instead of the ERD's `TIME`.
  - Interests: parents show interest in an activity, clubs follow up with a status. See
    `docs/interests.md`.
  - Funds (financial help): public list, managed by administrators. See `docs/funds.md`.
- **In review (`LogIn-endpoints-and-Workflow-allignment`):**
  - Login for all three roles and parent sign-up under `/api/auth`, `GET /api/auth/me`, password
    change. See `docs/auth.md`.
  - Only administrators create clubs (`POST /api/admin/clubs`, APPROVED at once) and add
    representatives, with a temporary password the representative must change first. The public
    `POST /api/clubs` is gone.
  - The logged-in account's own data moved to `/api/me/...` (children, saved activities,
    interests, own club, own club's activities and interests); the owner comes from the token.
    `/api/parents/...`, `POST /api/parents`, `PUT /api/clubs/:id` and `/api/interests` are gone.
  - Parents never see unapproved content: saving or listing a pending activity is hidden too.
  - Club details are no longer reviewed (`PUT /api/me/club` is online at once); the club approval
    status is kept but unused.
  - BPMN v3 (Dec 2026): visitors get a 2-activity preview and need a login for details; children
    have a birth month and favourite sports and `GET /api/activities?childId=` filters for one
    child; parents have an optional name/phone (`/api/me/profile`) that clubs see on interests;
    the Jeugdfonds questionnaire (`/api/eligibility-questionnaire`, placeholder questions, nothing
    stored); administrators can answer `NEEDS_CHANGES` with a `reviewNote`.
  - Administrators block/unblock parents and whole clubs (`PUT /api/admin/{parents,clubs}/:id/blocked`,
    `GET /api/admin/parents`). See `docs/admin.md#blocking`.
  - One login for every role (`POST /api/auth/login`, no role to choose; the per-role login URLs
    are gone). An email belongs to one account only: `account_emails` has every account's email as
    primary key, written with each new account (`registerEmail()` in `accounts.repository.ts`).
    See `docs/auth.md#one-email-one-account`.
  - Administrators manage the sports (`/api/admin/sports`; a sport in use can't be deleted). The
    seed only fills an empty sports table. See `docs/activities.md#managing-sports-administrators`.
- **In review (`feature/restore-approved-activity`):**
  - BPMN v3: an activity's content lives in versions (`activity_versions`, with the time slots and
    cost items; `activities.approvedVersionId` points to the approved one). Editing an `APPROVED`
    activity adds a new `PENDING` version and keeps the approved one; rejecting the change keeps it
    as `REJECTED` with the note for the club (parents see the approved version again), approving it
    deletes the old version. At most two versions per activity. The club and the administrator see
    the newest version, parents the approved one. See
    `docs/admin.md#rejecting-a-change-to-an-approved-activity`.
  - Reviewing an activity needs the `updatedAt` the administrator saw (`409` when the club changed
    it since then), and every edit or decision sets `updatedAt`.
- **In review (`Admin-Statistics`):**
  - The admin statistics dashboard from the business plan (Nov 2026): visits, searches (with and
    without results), times shown, opened and "Toon interesse" per club, funding page views and
    fund link clicks, questionnaire completions, and today's offer, under `/api/admin/statistics`,
    plus a club report and a demand report that hide numbers from 1 to 4. See `docs/statistics.md`.
  - No contact clicks: parents don't see a club's phone or email, so interests are the contact
    (C2). `*_remove_contact_clicks` drops the first version's `CONTACT_CLICK` events and column.
  - The public club routes and the club inside an activity no longer send the club's contact
    details; only the club itself and administrators see them.
  - `POST /api/statistics/events` (public) records what visitors and parents do in
    `statistic_events`, without any account, child or device. Nothing is recorded for clubs,
    administrators or robots. Not measured is `null`, never 0; months are Europe/Amsterdam.
  - `npm run statistics:demo` adds simulated events locally (`-- --remove` deletes them).
  - Open: the upper age group, how long raw events are kept, rate limiting on the events endpoint,
    the privacy statement and a review by a privacy adviser.
- **Not built yet (known gaps):**
  - No rate limiting on the login endpoints; no logout/token revocation; no forgotten-password
    flow (needs email).
  - No email notifications (e.g. to a club when a new interest arrives).
  - BPMN v3 gaps: the privacy statement at sign-up, notifications (processes 3-6, incl. the club's
    update to interested parents), and the real Jeugdfonds questions.
  - No CI pipeline: run the checks below yourself before opening a PR.

## Tech stack (decided)

| Layer      | Choice                                                                             |
| ---------- | ---------------------------------------------------------------------------------- |
| Runtime    | Node.js 24 (`.nvmrc`), TypeScript (strict), CommonJS                               |
| Web        | Express 5 (async errors reach the error handler without `try/catch`), helmet, cors |
| Database   | MySQL 8.4 (Docker Compose locally), Prisma 7 ORM with the MariaDB driver adapter   |
| Validation | Zod 4 (`schema.parse()` in controllers; also validates env vars at startup)        |
| Auth       | JWT (HS256, `JWT_SECRET`) for club representatives; scrypt password hashes         |
| Tests      | Vitest + Supertest against a real `local_heroes_test` database                     |
| Quality    | ESLint (typescript-eslint), Prettier (single quotes, width 100)                    |

## Repository layout

```text
database/       schema.prisma, migrations/ (generated, never edit), seed.ts, docker-init/
docs/           Feature and architecture docs (see the index below)
postman/        Postman collections per feature
scripts/        Developer tools (create-dev-token.ts)
src/
  routes/ -> controllers/ -> services/ -> repositories/ -> Prisma -> MySQL
  validators/   Zod schemas for body, query and URL params
  types/        Repository input types and response DTOs
  middleware/   errorHandler, notFound, requireParent, requireClubRepresentative,
                requireAdministrator, requireAccount (+ optionalAccount)
  errors/       AppError (expected errors with a status code)
  config/env.ts Validated environment variables
  generated/    Prisma Client (not in git; `npm install` or `npx prisma generate` recreates it)
tests/          One test file per feature (+ *.service.test.ts with mocked repositories)
```

Files are named `<feature>.<layer>.ts` with the feature in plural camelCase
(`savedActivities.service.ts`). Other layers are imported as a namespace
(`import * as childrenRepository from ...`).

## Rules that matter

1. **Layers.** route → controller → service → repository. Only repositories (and seed, scripts,
   tests) import `prisma`. Services never touch `req`/`res`. Controllers contain no business rules.
2. **Validate all input in the controller** with a Zod schema's `.parse()`: body, query and URL
   params (`z.coerce.number().int().positive()` for ids). Reuse existing schemas
   (`common.validator.ts`, `idParamsSchema`, `passwordSchema`, `emailSchema`) instead of
   writing the same rule again.
3. **Expected errors are `AppError(status, message)`**; `errorHandler` turns them (and `ZodError`)
   into `{ "error": { "message", "details"? } }`. Never send internal error details to the client.
   API messages are in English.
4. **Never send Prisma records to the client.** Map them to a DTO in the service
   (`toXResponse()`); DTO types live in `src/types/`. A password hash never leaves the server.
5. **Ownership comes from the token.** The logged-in account's own data is under `/api/me`; use
   `getParent(req)` / `getClubRepresentative(req)`, never an owner id from the URL or body. Put the
   owner in the query's `where` (`{ id, clubId }`, `{ id, parentId }`) so the check and the write
   are one operation. Every non-public route has a `require*` middleware. The club comes from the
   database via the token, never from the
   body. Someone else's **child** gives 404 (don't reveal it exists); someone else's **club or
   activity** (public data) gives 403.
6. **Status codes and shapes are consistent:** 201 when something is created, 200 for reads and
   updates, 204 with no body for deletes. Simple lists are `{ data: [...] }`; paginated lists are
   `{ data, pagination }` (`PaginatedResponse`, `page`/`pageSize` from `paginationQuerySchema`).
7. **Money is exact:** `DECIMAL` in MySQL, a string like `"32.50"` in JSON, never JavaScript number
   arithmetic on amounts. Cost items are never summed into one total.
8. **Store as little as possible about children:** birth year and month (never the day), name
   and favourite sports optional. Send a club the age, not the birth month, and never the
   favourite sports. `null` means
   "not shared"; blank strings become `null`. Deleting a parent cascades to children and their
   saved activities.
9. **Passwords** only through `password.service.ts`; emails are trimmed and lowercased. **One email,
   one account** across all roles: create every account with `registerEmail()` from
   `accounts.repository.ts`, so its email lands in `account_emails` in the same write.
10. **Unique constraints are the final check** for races: catch Prisma `P2002` in the repository and
    turn it into a 409 or the existing row. `P2025` = record not found.
11. **Schema changes** always go through `npm run db:migrate -- --name <change>`; commit the new
    migration folder and never edit one that is already on `dev`. Rules Prisma can't express go in
    hand-written CHECK constraints (`--create-only`). Never create or rename a migration folder by
    hand: Prisma names it with the current time, and migrations run in name order, so a made-up
    (e.g. future) timestamp makes a teammate's newer migration run before it.
12. **Every feature has tests** against the real test database, covering the happy path,
    validation (400), not found (404) and who may do what (401/403/404). Add every new table to
    the `beforeEach` cleanup of the tests that create its rows (child tables first).
13. **Copy the closest existing feature.** Activities is the full reference; children is the
    reference for routes nested under a parent. If you do something differently, say why in the PR.

## Before opening a PR

```bash
npm run typecheck && npm run lint && npm run format:check && npm test
```

Tests need MySQL running (`docker compose up -d`). If typecheck complains that a Prisma model
does not exist, the generated client is stale: run `npx prisma generate`.

Branch from `dev` as `feature/<short-name>`, open the PR into `dev`, fill in the PR template.
See `docs/contributing.md` for the review checklist.

## Working conventions

- Code, identifiers, commits, docs and API messages in English. Commit messages in the imperative
  ("Add saved activity routes").
- Comments explain **why**, not what. English comments are the default; bilingual comments
  (`// EN: ...` followed by `// NL: ...`) are allowed, as in the saved activities feature.
- Data shown to Dutch users as-is (sport names, seed data, test data) is in Dutch. Use fictional
  data in tests and seeds; secrets only in `.env`, never in the repo.
- Keep `docs/` in step with the code: a new or changed endpoint updates its feature doc,
  `docs/api-overview.md`, and the Postman collection; a merged feature updates **Status** above.
- A changed response or request shape also needs the Frontend (`../Frontend`) updated: its types
  mirror these DTOs. See `../Frontend/docs/adding-a-feature.md#when-a-backend-endpoint-changes`.

## Docs index

- `docs/architecture.md` – layers, request flow, error format, auth, data model, design decisions
- `docs/api-overview.md` – every endpoint on one page, with who may call it
- `docs/activities.md` – activities, sports and cost items; the reference feature and how to copy it
- `docs/clubs.md` – sports clubs, club representatives, passwords
- `docs/parents-and-children.md` – parent profile, children, saved activities, Jeugdfonds questionnaire
- `docs/interests.md` – parents showing interest in an activity, clubs following up
- `docs/funds.md` – financial help (funds), managed by administrators
- `docs/admin.md` – administrators, reviewing activities, blocking accounts
- `docs/statistics.md` – the admin statistics: events, privacy rules, periods, reports
- `docs/auth.md` – accounts, login, temporary passwords, who may do what
- `docs/testing.md` – test setup, test types, what each feature must test, common problems
- `docs/contributing.md` – branches, PRs, review checklist, mistakes we have seen in reviews
- `README.md` – getting started, scripts, project structure
