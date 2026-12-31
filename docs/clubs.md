# Sports clubs and club representatives

An administrator creates a sports club together with its first club representative; clubs can't
sign up themselves. Activities belong to a club (see [activities.md](activities.md)), and only a
representative of that club may change them. Logging in is described in [auth.md](auth.md).

## The data

```text
SportsClub 1 ──── * ClubRepresentative
     │ 1
     * Activity
```

| Table                  | Notes                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------- |
| `sports_clubs`         | Club details and contact person. `approvalStatus` (kept, see below), `blockedAt`.     |
| `club_representatives` | `email` is unique. `passwordHash` is a scrypt hash. `mustChangePassword` (see below). |

**What is optional.** Only `name` and `address` are required. `description`, `contactName`,
`contactPhone` and `contactEmail` may be `null`: a club may choose not to share them in the app, and
the frontend then simply doesn't show them.

**Contact details are never public.** Parents reach a club only with "Toon interesse"
([interests.md](interests.md)), so the club gets the request in the app and the statistics can count
it. The public `GET /api/clubs` and `GET /api/clubs/:id`, and the club inside an activity, leave out
`contactName`, `contactPhone` and `contactEmail` (`PublicClubResponse`). Only the club itself
(`/api/me/club`) and administrators see them. `null` is the only way to say "not shared": the API turns
`""` and whitespace into `null`, and CHECK constraints refuse blank text in the database. The
representative's `name`, `email` and password are always required, because they make up the account.

The migration `*_complete_clubs_and_representatives` renamed `email`/`phone` to `contactEmail`/
`contactPhone`. For existing rows: clubs became `APPROVED`; blank values became `NULL`; a phone
number longer than the new 20 characters became `NULL` (a cut-off number would be wrong);
`contactName` stays `NULL`, because we don't publish a person's name without the club choosing to;
existing representatives got an empty password hash (no password matches it).

**Passwords.** Representatives and parents use the same code: `src/services/password.service.ts`
hashes and checks every password, and `passwordSchema` in `src/validators/common.validator.ts`
decides which passwords are accepted (8 to 128 characters, not only spaces). A hash is stored as
`scrypt$N$r$p$salt$hash`, with the scrypt settings in the hash itself, so they can be raised later
without breaking existing accounts.

## Endpoints

| Method | URL                                    | Who                                                  | Success |
| ------ | -------------------------------------- | ---------------------------------------------------- | ------- |
| GET    | `/api/clubs`                           | everyone; approved, not blocked (`page`, `pageSize`) | 200     |
| GET    | `/api/clubs/:id`                       | everyone; a hidden or blocked club is a `404`        | 200     |
| POST   | `/api/admin/clubs`                     | administrator (creates club + representative)        | 201     |
| POST   | `/api/admin/clubs/:id/representatives` | administrator (adds a representative)                | 201     |
| GET    | `/api/me/club`                         | representative: their own club, any status           | 200     |
| PUT    | `/api/me/club`                         | representative: their own club, no review needed     | 200     |
| GET    | `/api/me/club/activities`              | representative: all own activities, any status       | 200     |

Administrators also see and review clubs of every status under `/api/admin`, see
[admin.md](admin.md). The club's interests are under `/api/me/club/interests`, see
[interests.md](interests.md).

Other status codes: `400` invalid input, `401` no or invalid token, `403` temporary password not
changed yet or club blocked, `404` club not found, `409` representative email already in use.

**Approval status and blocking.** A club is created `APPROVED` and stays that way: club details
are not reviewed. The `approvalStatus` column and the admin endpoint for it are kept (an
administrator could still reject a club), but nothing in the normal flow changes it. To take a
club offline, an administrator **blocks** it (`blockedAt`, shown as `"blocked": true|false` in the
club's JSON); see [admin.md](admin.md#blocking).

### POST /api/admin/clubs

```json
{
  "club": {
    "name": "VV Eindhoven Noord",
    "description": "Voetbalvereniging voor de hele familie.",
    "address": "Sportlaan 10, 5612 AB Eindhoven",
    "contactName": "Jan de Vries",
    "contactPhone": "040 765 4321",
    "contactEmail": "info@vveindhovennoord.nl"
  },
  "representative": {
    "name": "Jan de Vries",
    "email": "jan@vveindhovennoord.nl",
    "temporaryPassword": "tijdelijk-wachtwoord"
  }
}
```

The club and representative are saved in one transaction. The administrator checked the club, so
it is `APPROVED` at once, with the administrator as reviewer; an `approvalStatus` in the body is
ignored. Emails are trimmed and lowercased. The representative gets `mustChangePassword: true`: the
administrator passes the temporary password on, and the representative must replace it before
they can do anything else (see [auth.md](auth.md#temporary-passwords)). Response `201`:

```json
{
  "club": { "id": 2, "name": "VV Eindhoven Noord", "...": "...", "approvalStatus": "APPROVED" },
  "representative": {
    "id": 2,
    "name": "Jan de Vries",
    "email": "jan@vveindhovennoord.nl",
    "mustChangePassword": true
  }
}
```

`POST /api/admin/clubs/:id/representatives` takes the `representative` object alone and adds one
more representative (also with a temporary password) to an existing club.

### PUT /api/me/club

Send all club fields (the `club` object above). The club is the representative's own, taken from
the token. The fields replace the current details, so an optional field you leave out is cleared
(`null`). The change is visible at once: only activities are reviewed, not club details. The
approval status and the blocked state cannot be set this way.

### GET /api/me/club/activities

The club's own activities of every status (`page`, `pageSize`, optional `approvalStatus`), so the
club can see what is still waiting for review, needs changes or was rejected. Same shape as
`GET /api/activities`; `reviewNote` holds the administrator's note (see
[admin.md](admin.md#endpoints)). `?approvalStatus=NEEDS_CHANGES` lists what the club still has to
fix; editing such an activity sends it back for review.

## Not part of this feature

- **A reason for rejecting a club** (activities have a `reviewNote`, see [admin.md](admin.md)).
- **Removing a representative** or a club through the API.
