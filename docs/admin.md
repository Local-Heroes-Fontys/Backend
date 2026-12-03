# Administrators: reviewing clubs and activities

Administrators decide what parents get to see. Every new club and every new activity starts as
`PENDING`; an administrator approves (`APPROVED`) or rejects (`REJECTED`) it.

## What parents see

The public endpoints (`/api/clubs`, `/api/activities`) only show:

- clubs that are `APPROVED`;
- activities that are `APPROVED` **and** belong to an `APPROVED` club.

Anything else is left out of the lists and is a `404` on the detail endpoints, as if it doesn't
exist. So approving an activity of a club that is still pending does not publish it yet: it appears
as soon as the club is approved too.

When a club representative changes their club (`PUT /api/clubs/:id`) or an activity
(`PUT /api/activities/:id`), it goes back to `PENDING`, because the new content has not been
reviewed. Changing a club therefore hides its activities until the club is approved again.

## The data

```text
Administrator 0..1 ──── * SportsClub   (reviewedById)
Administrator 0..1 ──── * Activity     (reviewedById)
```

| Table / column                      | Notes                                                                      |
| ----------------------------------- | -------------------------------------------------------------------------- |
| `administrators`                    | `name`, unique `email`, `passwordHash` (scrypt, the same as other users)   |
| `approvalStatus` (clubs/activities) | `PENDING`, `APPROVED` or `REJECTED`                                        |
| `reviewedById`                      | The ERD's `approved_by`: who made the last decision, approve **or** reject |
| `reviewedAt`                        | When that decision was made                                                |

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

There is no login endpoint yet (the same as for club representatives). Get a token with:

```bash
npm run token:dev -- beheerder@localheroes.nl
```

Tokens carry a role. An administrator's token is refused on the representative endpoints, and a
representative's token is refused on `/api/admin`, so a club can never approve itself. The
administrator is looked up in the database on every request, so a deleted administrator's token
stops working immediately.

## Endpoints

All of these need `Authorization: Bearer <administrator token>`.

| Method | URL                                         | What                          | Success |
| ------ | ------------------------------------------- | ----------------------------- | ------- |
| GET    | `/api/admin/clubs`                          | Clubs of every status         | 200     |
| GET    | `/api/admin/clubs/:id`                      | Any club                      | 200     |
| PUT    | `/api/admin/clubs/:id/approval-status`      | Approve or reject a club      | 200     |
| GET    | `/api/admin/activities`                     | Activities of every status    | 200     |
| GET    | `/api/admin/activities/:id`                 | Any activity                  | 200     |
| PUT    | `/api/admin/activities/:id/approval-status` | Approve or reject an activity | 200     |

Administrators also manage the funds (financial help) under `/api/admin/funds`; see
[funds.md](funds.md).

Other status codes: `400` invalid input, `401` no token or not an administrator's token, `404` not
found.

**Lists.** Both lists take `page`, `pageSize` and `approvalStatus`. `?approvalStatus=PENDING` is the
review queue. The activity list also takes the public filters `sportId`, `clubId` and `age`. The
responses look exactly like the public ones (see [clubs.md](clubs.md) and
[activities.md](activities.md)).

**Reviewing.** Body:

```json
{ "approvalStatus": "APPROVED" }
```

or `"REJECTED"`. `PENDING` is refused: something only goes back to `PENDING` when the club changes
it. An administrator can change an earlier decision at any time, for example reject an approved
club to take it offline. The response is the updated club or activity.

## Not part of this feature

- **A reason for rejecting**, so the club knows what to change.
- **Showing a club its own pending or rejected items.** The public endpoints hide them, also from
  the club itself; the club does get the item back from its own `POST`/`PUT`. A "my club" endpoint
  for representatives can show everything of their own club later.
- **Logging in** with the administrator's password. Until then, use `npm run token:dev`.
