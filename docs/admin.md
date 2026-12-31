# Administrators: reviewing activities and blocking accounts

Administrators decide what parents get to see. They create the club accounts (an administrator's
club is `APPROVED` at once, see [clubs.md](clubs.md)). Every new **activity** starts as `PENDING`,
and so does every changed activity; an administrator approves (`APPROVED`), rejects (`REJECTED`)
or sends it back with a note (`NEEDS_CHANGES`, see [Endpoints](#endpoints)). Until it is approved
parents don't see it.

A club edits its own details (`PUT /api/me/club`) **without review**: the change is online at once.
Administrators also manage the **sports** list and the **funds** (see
[activities.md](activities.md#managing-sports-administrators) and [funds.md](funds.md)).
Separately from reviewing, an administrator can **block** a parent or a whole club when needed (see
[Blocking](#blocking)), and sees the usage **statistics** under `/api/admin/statistics` (see
[statistics.md](statistics.md)).

## What parents see

The public endpoints (`/api/clubs`, `/api/activities`) only show:

- clubs that are `APPROVED` and not blocked;
- activities that have an approved version, no change that waits for a review (`PENDING` or
  `NEEDS_CHANGES`), **and** belong to such a club. Parents see the approved version.

Anything else is left out of the lists and is a `404` on the detail endpoints, as if it doesn't
exist. The same rule applies to parents' saved activities and interests (`visibleToParentsWhere`
in `activities.repository.ts`).

When a club representative changes an activity (`PUT /api/activities/:id`), it goes back to
`PENDING`, because the new content has not been reviewed: it is hidden until an administrator
decides. The change is a new version of the activity: if the activity was `APPROVED`, the approved
version is kept, so parents see it again when the change is rejected (see
[Rejecting a change](#rejecting-a-change-to-an-approved-activity)).

**The club's approval status is kept but not used in the normal flow.** Clubs are created
`APPROVED` and nothing sends a club back to `PENDING`. The column and
`PUT /api/admin/clubs/:id/approval-status` stay, so an administrator can still reject a club; to take
a club offline, blocking is the intended tool.

## The data

```text
Administrator 0..1 ──── * SportsClub        (reviewedById)
Administrator 0..1 ──── * ActivityVersion   (reviewedById, reviewNote)
```

An activity's decision is stored on its versions (see
[activities.md](activities.md#the-data)): each version gets its own.

| Table / column                               | Notes                                                                      |
| -------------------------------------------- | -------------------------------------------------------------------------- |
| `administrators`                             | `name`, unique `email`, `passwordHash` (scrypt, the same as other users)   |
| `approvalStatus` (clubs / activity versions) | `PENDING`, `APPROVED`, `REJECTED`; activities also `NEEDS_CHANGES`         |
| `reviewNote` (activity versions)             | The note to the club; see "Needs changes" below                            |
| `reviewedById`                               | The ERD's `approved_by`: who made the last decision, approve **or** reject |
| `reviewedAt`                                 | The ERD's `approved_at`: when that decision was made                       |
| `approvedVersionId` (activities)             | The version an administrator approved last; `NULL` until there is one      |

`reviewedById` and `reviewedAt` are `NULL` while something is `PENDING` (a CHECK constraint refuses a
pending row with a `reviewedAt`). Deleting an administrator keeps their decisions; only
`reviewedById` becomes `NULL`.

The migration `*_add_administrators` made all existing activities `APPROVED`, so nothing that was
already online disappeared. Their reviewer stays `NULL`, because nobody actually reviewed them.

## Creating an administrator

There is no public sign-up. Create one from the command line (also in production):

```bash
ADMIN_PASSWORD='een-sterk-wachtwoord' npm run admin:create -- beheer@localheroes.nl "Naam Beheerder"
```

The password is read from `ADMIN_PASSWORD` so it doesn't end up in your shell history, and follows
the same rules as every other password (8 to 128 characters). In development, `npm run db:seed` also
adds `beheerder@localheroes.nl`.

## Logging in

`POST /api/auth/login` with email and password, like every account (see [auth.md](auth.md)). Locally,
`npm run token:dev -- beheerder@localheroes.nl` prints a token without the password.

Tokens carry a role. An administrator's token is refused on the representative endpoints, and a
representative's token is refused on `/api/admin`, so a club can never approve itself. The
administrator is looked up in the database on every request, so a deleted administrator's token
stops working immediately.

## Endpoints

All of these need `Authorization: Bearer <administrator token>`.

| Method | URL                                         | What                          | Success |
| ------ | ------------------------------------------- | ----------------------------- | ------- |
| GET    | `/api/admin/clubs`                          | Clubs of every status         | 200     |
| GET    | `/api/admin/clubs/:id`                      | Any club, also a blocked one  | 200     |
| PUT    | `/api/admin/clubs/:id/approval-status`      | Approve or reject a club      | 200     |
| PUT    | `/api/admin/clubs/:id/blocked`              | Block or unblock a club       | 200     |
| GET    | `/api/admin/activities`                     | Activities of every status    | 200     |
| GET    | `/api/admin/activities/:id`                 | Any activity                  | 200     |
| PUT    | `/api/admin/activities/:id/approval-status` | Approve or reject an activity | 200     |
| GET    | `/api/admin/parents`                        | Parent accounts               | 200     |
| PUT    | `/api/admin/parents/:id/blocked`            | Block or unblock a parent     | 200     |

Administrators also manage the funds (financial help) under `/api/admin/funds`; see
[funds.md](funds.md).

Other status codes: `400` invalid input, `401` no token or not an administrator's token, `404` not
found, `409` the activity changed since the administrator opened it (see below).

**Lists.** Both lists take `page`, `pageSize` and `approvalStatus`. `?approvalStatus=PENDING` is the
review queue. The activity list also takes the public filters `sportId`, `clubId` and `age`. The
responses look exactly like the public ones (see [clubs.md](clubs.md) and
[activities.md](activities.md)).

**Reviewing.** Body for a club:

```json
{ "approvalStatus": "APPROVED" }
```

or `"REJECTED"`. `PENDING` is refused: an activity only goes back to `PENDING` when the club
changes it. An administrator can change an earlier decision at any time. The response is the
updated club or activity.

For an **activity**, also send its `updatedAt` as the administrator saw it (from the activity in
`GET /api/admin/activities` or `GET /api/admin/activities/:id`). It is required (`400` without):

```json
{ "approvalStatus": "APPROVED", "updatedAt": "2026-12-09T10:00:00.000Z" }
```

If the activity changed since then (the club edited it while the administrator was looking), the
decision could be about a version the administrator never saw. The API then answers `409` and
decides nothing: reload the activity and decide again. A decision changes `updatedAt` too, so a
second decision needs the `updatedAt` from the first response.

**Needs changes (activities only).** BPMN v3, process 4: instead of approving or rejecting, the
administrator writes what the club must change and sends the activity back:

```json
{
  "approvalStatus": "NEEDS_CHANGES",
  "reviewNote": "Vul ook de kosten voor kleding in.",
  "updatedAt": "2026-12-09T10:00:00.000Z"
}
```

| Decision        | `reviewNote`                                    |
| --------------- | ----------------------------------------------- |
| `APPROVED`      | not allowed (`400`); an earlier note is removed |
| `REJECTED`      | optional, e.g. why it doesn't fit the platform  |
| `NEEDS_CHANGES` | required, 3 to 1000 characters (`400` without)  |

The note is trimmed; a blank note counts as none. A new decision replaces the old note. The club
sees `approvalStatus` and `reviewNote` on its own activities (`GET /api/me/club/activities`,
`?approvalStatus=NEEDS_CHANGES` lists what it still has to fix). Parents don't see the activity.
When the club edits it (`PUT /api/activities/:id`), it goes back to `PENDING` and the note is
cleared: that is how the club "sends it again". `?approvalStatus=NEEDS_CHANGES` works in the admin
list too.

`NEEDS_CHANGES` is refused for clubs (`400`; also a CHECK constraint): club details are not reviewed.
The database also refuses `NEEDS_CHANGES` without a note, and a note on a `PENDING` or `APPROVED`
activity version (CHECK constraints, moved to `activity_versions` in `*_add_activity_versions`).

### Rejecting a change to an approved activity

BPMN v3: a rejected change must not take a good activity offline. An activity's content lives in
versions (`activity_versions`, each with its own time slots and cost items). When a club edits an
`APPROVED` activity, the change is saved as a **new** `PENDING` version and the approved version
stays (`activities.approvedVersionId` points to it). The club and the administrator see the newest
version, so the activity is `PENDING` with the new content, hidden from parents as before. Then the
administrator decides about the new version:

| Decision        | Result                                                                                          |
| --------------- | ----------------------------------------------------------------------------------------------- |
| `APPROVED`      | The new version goes online and becomes the approved one; the old version is deleted.           |
| `REJECTED`      | The new version stays as `REJECTED`, with the note; parents see the approved version again.     |
| `NEEDS_CHANGES` | Both are kept, hidden from parents; the club edits again, and the final decision follows above. |

- The response to a rejection shows `"approvalStatus": "REJECTED"` with the new content and the
  note, and so does the club's own list: the club sees that its change was rejected, and why. The
  rejected version records who rejected it and when.
- Parents see the **approved** version: the details, the list (its filters check the approved
  version too), saved activities and interests.
- When the club edits again, the new version replaces the rejected one. An activity has **at most
  two** versions: the approved one and one newer version from the club. Each edit replaces the
  newer one; the approved one stays.
- A new activity that was never approved has only one version: rejecting it gives `REJECTED`, as
  before.
- An administrator who rejects or sends back the approved version itself (no change from the club
  is newer) takes the activity offline: `approvedVersionId` becomes `NULL`. While a rejected change
  is the newest version, a new decision is about that change; to hide the activity then, send the
  change back with `NEEDS_CHANGES` or block the club.
- Editing and reviewing lock the activity's row with an `UPDATE` that also sets `updatedAt` (a
  nested write alone doesn't change it), so two requests at the same time can't leave two waiting
  versions. The review's `UPDATE` only matches while `updatedAt` is what the administrator saw, so
  the check and the decision are one step. Deleting the activity deletes all its versions.
- A sport that any version uses, also the approved one behind a change, can't be deleted (foreign
  key, `409`).

## Blocking

Blocking is not part of reviewing: it is for accounts that misbehave (spam, fake clubs, abuse).
Body for both `PUT .../blocked` endpoints:

```json
{ "blocked": true }
```

`{ "blocked": false }` unblocks. The response is the updated club (with `"blocked": true`) or
parent (`{ id, email, createdAt, blocked }`, never children or a password hash). Nothing is
deleted, so unblocking restores everything exactly as it was. Blocking twice keeps the first
`blockedAt` date.

| Blocked | Effect                                                                                    |
| ------- | ----------------------------------------------------------------------------------------- |
| Parent  | Login gives `403` (only after the right password; a wrong one is still `401`). Tokens     |
|         | already issued stop working at once (`403` on `/api/me/...` and `/api/auth/me`). Clubs no |
|         | longer see the parent's interests.                                                        |
| Club    | All its representatives get `403` at login and with their tokens. The club and all its    |
|         | activities disappear from the website, from saved activities and from interests; parents  |
|         | can't show new interest. Administrators still see the club.                               |

Representatives are blocked through their club, not one by one: a club that misbehaves is the
case we need, and it keeps one switch per club.

`GET /api/admin/parents` lists parent accounts (`page`, `pageSize`), newest first, and takes
`email` (part of the address, case ignored) and `blocked` (`true`/`false`) to search.

## Not part of this feature

- **Removing clubs or representatives**: the administrator can create them, not delete them yet.
