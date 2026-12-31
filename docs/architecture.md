# Architecture

How the backend is built and why. Feature details are in the feature docs
([activities](activities.md), [clubs](clubs.md), [parents and children](parents-and-children.md)).

## Overview

```text
Browser (React SPA, ../Frontend)
   │  JSON over HTTP, /api/...
   ▼
Express app (src/app.ts): helmet → cors (CORS_ORIGIN) → express.json → /api routes
   │                                                   → notFound → errorHandler
   ▼
route → [middleware] → controller → service → repository → Prisma Client → MySQL 8.4
```

One Node.js process, one MySQL database. No background jobs, no cache, no file storage yet.

## The layers

| Layer      | Folder              | Does                                                                                | Never                                 |
| ---------- | ------------------- | ----------------------------------------------------------------------------------- | ------------------------------------- |
| Route      | `src/routes/`       | Maps method + URL to a controller, adds middleware (`requireClubRepresentative`)    | Logic of any kind                     |
| Controller | `src/controllers/`  | `schema.parse()` on body/query/params, calls one service function, sets status code | Business rules, database calls        |
| Validator  | `src/validators/`   | Zod schemas and the input types inferred from them                                  | Database lookups                      |
| Service    | `src/services/`     | Business rules: existence, ownership, conflicts; maps records to DTOs               | `req`/`res`, Prisma calls             |
| Repository | `src/repositories/` | Prisma queries; translates Prisma error codes into `null`/`false`                   | HTTP status codes, business decisions |
| Types      | `src/types/`        | Repository input types and response DTOs                                            | Runtime code                          |

Express 5 passes errors from async handlers to `errorHandler` by itself, so controllers and
middleware just `throw`; there is no `try/catch` or `next(err)` in them.

### Route registration

All routers are registered in `src/routes/index.ts` under `/api`. A router mounted under a URL
param uses `Router({ mergeParams: true })` so the param (`:childId`) is visible. A more specific
mount path (`/me/children/:childId/saved-activities`, `/me/club/interests`) is registered
**before** the less specific one (`/me/children`, `/me/club`).

## Errors

`AppError(statusCode, message)` is for expected problems; its message is sent to the client. The
error handler (`src/middleware/errorHandler.ts`) produces one shape for everything:

```json
{ "error": { "message": "Child not found" } }
```

| Thrown                       | Status  | Body                                                                               |
| ---------------------------- | ------- | ---------------------------------------------------------------------------------- |
| `AppError`                   | its own | `{ error: { message } }`                                                           |
| `ZodError` (from `.parse()`) | 400     | `{ error: { message: "Validation failed", details: [{ field, message }] } }`       |
| Invalid JSON body            | 400     | `{ error: { message: "Request body is not valid JSON" } }`                         |
| Unknown route                | 404     | `{ error: { message: "Route not found: GET /api/..." } }`                          |
| Anything else                | 500     | `{ error: { message: "Internal server error" } }` (details only in the server log) |

## Authentication and ownership

The details, with all login endpoints, are in [auth.md](auth.md).

| Who                 | How they are identified                                                                                                                        |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Anyone              | Nothing needed for sports, clubs, funds, parent sign-up and login, and a **preview** (2 items) of the activity list                            |
| Any logged-in       | `requireAccount` (any role, account checked in the database) for the activity details; `optionalAccount` on the list shows more when logged in |
| Parent              | `Bearer` JWT from `/api/auth/login`; `requireParent` loads the parent from the database                                                        |
| Club representative | `Bearer` JWT; `requireClubRepresentative` loads the representative **and their club from the database**; 403 while the password is temporary   |
| Administrator       | `Bearer` JWT; `requireAdministrator` loads the administrator from the database                                                                 |

- The JWT (`src/services/auth.service.ts`) holds only the account id (`sub`) and the role, signed
  with HS256 and `JWT_SECRET`, valid 8 hours. A token of one role is refused (`401`) wherever
  another role is needed. `npm run token:dev -- <email>` prints a token outside production.
- The logged-in account's own data is under `/api/me`; the owner comes from the token, never from
  the URL. Where an id is in the URL, ownership is part of the query
  (`where: { id, clubId }` / `{ id, parentId }`), so a user can never read or change another
  user's rows, even with a guessed id.
- 403 vs 404: club and activity data is public, so "this is not yours" (403) reveals nothing.
  A child or an interest of someone else gives **404**, so the API never confirms that it exists.
- Login gives the same `401` for an unknown email and a wrong password, and checks a dummy hash
  for an unknown email, so it doesn't reveal who has an account.

## Data model

```text
Sport 1 ──── * ActivityVersion 1..2 ──── 1 Activity * ──── 1 SportsClub 1 ──── * ClubRepresentative
                 │ 1                          │ 1   (approvedVersionId → one of its versions)
                 ├──── * ActivitySchedule     ├──── * SavedActivity * ──── 1 Child * ──── 1 Parent
                 └──── * CostItem             └──── * Interest   (* ──── 1 Parent, * ──── 0..1 Child)

Administrator 0..1 ──── * SportsClub, * ActivityVersion   (reviewedBy)
Fund                                                (stands alone)
AccountEmail 1 ──── 1 Parent | ClubRepresentative | Administrator   (one email, one account)
```

The source of truth is the ERD agreed with the stakeholder (December 2026). Where the schema
differs from it on purpose, the reason is in the table below or in the feature doc.

| Table                    | Key points                                                                                     |
| ------------------------ | ---------------------------------------------------------------------------------------------- |
| `sports`                 | Managed by administrators (seed fills an empty table), Dutch names, unique name                |
| `sports_clubs`           | `approvalStatus` (created APPROVED), `reviewedBy`, `blockedAt`; optional contact fields        |
| `club_representatives`   | Unique email, scrypt `passwordHash`, `mustChangePassword`; created by an administrator         |
| `administrators`         | Unique email, scrypt `passwordHash`; created by script, no sign-up                             |
| `activities`             | Id, club (`Restrict`), `approvedVersionId`: the stable part that others point to               |
| `activity_versions`      | Content, `locationType`, approval status, `reviewedBy`, `reviewNote`; CHECKs; sport `Restrict` |
| `activity_schedules`     | 1+ weekly slots (`dayOfWeek`, `"HH:mm"` times, not `TIME`); cascade with the version           |
| `cost_items`             | `DECIMAL(8,2)` amount, free-text type, ONE_TIME/MONTHLY/YEARLY; cascade with the version       |
| `parents`                | Unique email, scrypt `passwordHash`, optional `name`/`phone`, `blockedAt`                      |
| `children`               | `birthYear` (`YEAR`) + `birthMonth`, optional `name`; cascade with the parent                  |
| `child_favourite_sports` | Primary key `(childId, sportId)`; cascade with the child and the sport                         |
| `saved_activities`       | Primary key `(childId, activityId)`, `savedAt`; cascade with the child **and** the activity    |
| `interests`              | Parent + activity + optional child, `status`; unique per trio; cascade with all three          |
| `funds`                  | Financial help: name (unique), description, applicant, `applicationLink`; admin-managed        |
| `statistic_events`       | One row per visit, search, click...: no account, child or device; FKs `SetNull`; CHECKs        |
| `account_emails`         | Every account's email as primary key + a link to its one account; cascade with the account     |

**Activity versions** (BPMN v3; differs from the ERD, where the content is on `activities`, so a
rejected change can bring the approved content back): an activity's content is a version, and
an activity has at most two, the approved one and a newer one from the club. The club and the
administrator see the newest, parents the approved one. Approving the newer one deletes the old
version; rejecting it keeps it as `REJECTED` with the note, and parents see the approved version
again. See [admin.md](admin.md#rejecting-a-change-to-an-approved-activity).
`approvedVersionId` is `SetNull`, not `Restrict`: deleting an activity cascades to its versions,
and MySQL would let the pointer refuse that.

Delete rules, chosen on purpose:

- **Cascade** where the row has no meaning without its owner: versions, time slots, cost items,
  children, saved activities, interests, an account's email registration.
- **Restrict** where a delete would destroy other people's data by accident: a sport that an
  activity version uses, a club that still has activities, a club that still has representatives.

The schema is `database/schema.prisma`; Prisma generates the SQL in `database/migrations/`. CHECK
constraints (non-blank text, age range, time format, `startTime < endTime`, `amount >= 0`, fund
links start with `http(s)://`) are hand-written in migrations because Prisma's schema language can't describe them.

## Design decisions

| Decision                                             | Why                                                                                               |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Express + Prisma + MySQL, plain layered structure    | Easy for a student team to learn; one pattern for every feature                                   |
| Zod for input **and** env vars                       | One validation library; the app stops at startup with a clear message when `.env` is wrong        |
| DTOs mapped by hand in services                      | The API shape stays stable when the schema changes; secrets (hashes) can never leak by accident   |
| Money as `DECIMAL` / JSON string                     | Floats can't store most decimals exactly                                                          |
| Times as `"HH:mm"` text (ERD says `TIME`)            | Sorts correctly as text, no timezone conversions; Prisma maps `TIME` to a 1970 `Date`             |
| Someone else's interest is a `404`, also for clubs   | An interest is private family data, like a child: don't reveal that it exists                     |
| Child: birth year + month, never the day             | BPMN v3 needs the age for the filter; the day adds nothing, so it is not stored (privacy)         |
| Visitors get only 2 activities from the API          | A blurred list in the frontend must really hide the rest, so the server leaves it out             |
| Jeugdfonds answers are never stored                  | They describe a family's income; only the result on screen is needed                              |
| Club looked up from DB on every request              | A changed membership takes effect immediately and can't be faked in the token                     |
| scrypt from Node's `crypto`                          | No extra dependency; settings stored in each hash so they can be raised later                     |
| Real test database instead of mocks for API tests    | What we need to prove (constraints, cascades, filters, races) happens in MySQL                    |
| `PUT` to save an activity for a child                | Saving is idempotent: twice gives one row (201 first time, 200 after)                             |
| Only activities are reviewed, not club details       | Stakeholder decision (Dec 2026): a club keeps its own details up to date without waiting          |
| Statistics events name no person                     | Aggregates are all the dashboard needs (business plan); nothing to leak or to delete per family   |
| "Not measured" is `null`, never 0                    | Events exist only since recording started; a 0 would claim that nobody did it                     |
| Statistics months in Europe/Amsterdam, done in code  | The team reads Dutch dates; MySQL in Docker has no time zone tables                               |
| Blocking is a `blockedAt` date, separate from review | Unblocking restores everything (nothing deleted); a whole club is blocked, not one representative |

When you change a decision, update this table and say why.

## Maintenance notes

- **Changing the schema:** edit `schema.prisma` → `npm run db:migrate -- --name <change>` → commit
  the migration. A migration that is already on `dev` is never edited; add a new one.
- **Changing a validator rule that the database also checks:** add a migration that changes the
  CHECK constraint too.
- **Changing a response DTO:** the frontend depends on it. Update the feature doc,
  `docs/api-overview.md`, the Postman collection and the tests, and mention it in the PR.
- **New table:** add it to the `beforeEach` cleanup in every test file that creates its rows, in
  foreign-key order (children first).
- **New env variable:** add it to `src/config/env.ts`, `.env.example` and the `env` block of
  `vitest.config.mts` if tests need it.
