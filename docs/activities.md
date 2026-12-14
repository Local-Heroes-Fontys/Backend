# Activities: the example feature

Club representatives create and manage the activities of their club. Parents browse, filter and
view them. This feature is the reference for how we build features in this backend. When you add a
new one, copy its structure.

## Setup

See [Getting started](../README.md#getting-started). In short: `docker compose up -d`,
`npm run db:deploy`, `npm run db:seed`, `npm run dev`.

- **Migrations** live in `database/migrations/` and are generated from `database/schema.prisma`.
  `db:deploy` only applies migrations that haven't run yet. It never resets data.
- **The seed** (`database/seed.ts`) adds the starting sports (Voetbal, Zwemmen, Tennis, Basketbal,
  Judo), only when there are none yet: after that, administrators manage them.
  Outside production it also adds five demo clubs (one per sport), each with a representative and
  four to six activities. Every sport has activities from age 4 to 18, some free, indoor and
  outdoor. Most are approved (parents see them); three are `PENDING` (for the administrator to
  review). A club only gets a demo activity it has no activity of that name for.
  It only adds missing rows, so running it again is safe.

## The data

```text
SportsClub 1 ──── * Activity 1 ──── 1..2 ActivityVersion * ──── 1 Sport
                                         │ 1   │ 1
                                         │     * CostItem
                                         * ActivitySchedule  (1 or more)

Activity.approvedVersionId ──── 0..1 ActivityVersion   (the approved one, NULL until approved)
```

| Table                | Notes                                                                              |
| -------------------- | ---------------------------------------------------------------------------------- |
| `sports`             | Managed by administrators (see below). Dutch names, unique. Activities pick one.   |
| `activities`         | The part that never changes: id, club, dates, and `approvedVersionId`.             |
| `activity_versions`  | The content (name, sport, ages, `locationType`, location) and the review decision. |
| `activity_schedules` | The weekly time slots: `dayOfWeek`, `startTime`, `endTime` as `"HH:mm"`. Cascade.  |
| `cost_items`         | `amount` is `DECIMAL(8,2)`, `type` is free text. Cascade with the version.         |

**Versions.** What a club fills in is saved as a version of the activity. An activity has at most
two: the approved one, and a newer one from the club (waiting for a review, sent back or rejected).
The club and the administrator see the newest; parents see the approved one, and nothing while a
change waits for a review. This is how a rejected change keeps the approved version online (see
[admin.md](admin.md#rejecting-a-change-to-an-approved-activity)). Saved activities and interests
point to the activity, not a version, so they are kept through every change.

**The database checks the rules too.** The migrations `*_add_activity_checks`,
`*_align_activities_with_erd` and `*_add_activity_versions` add MySQL `CHECK` constraints for a
non-blank name and cost type,
`minAge <= maxAge <= 99`, `"HH:mm"` times, `startTime < endTime` and `amount >= 0`. The API
validates all of this first and gives clear messages. The constraints are a safety net for data that
doesn't come through the API, like seeds or manual SQL. Prisma's schema language can't describe
CHECK constraints, which is why they're written by hand in those migrations. If you change a rule in
the validator, add a new migration that changes the constraint too.

**Times are `"HH:mm"` text, not `TIME` as in the ERD.** Zero-padded 24-hour times sort correctly as
text, and Prisma would turn a `TIME` column into a JavaScript `Date` on 1 January 1970, which brings
timezone conversions. The API contract is the same either way.

Allowed values:

| Field                 | Values                                                    |
| --------------------- | --------------------------------------------------------- |
| `locationType`        | `INDOOR`, `OUTDOOR`                                       |
| `schedules.dayOfWeek` | `MONDAY` … `SUNDAY`                                       |
| `costItems.type`      | Free text, 1–100 characters, Dutch (e.g. `"Contributie"`) |
| `costItems.frequency` | `ONE_TIME`, `MONTHLY`, `YEARLY`                           |

## How a request flows

Take `POST /api/activities`:

| Step | File                                          | What happens                                                                                                                    |
| ---- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 1    | `src/routes/activities.routes.ts`             | Matches the URL and runs `requireClubRepresentative` first.                                                                     |
| 2    | `src/middleware/requireClubRepresentative.ts` | Checks the `Bearer` token and loads the representative (and their club) from the database. 401 if invalid.                      |
| 3    | `src/controllers/activities.controller.ts`    | Validates the body with `activityBodySchema.parse()`. Invalid input gives a 400 with a list of fields.                          |
| 4    | `src/validators/activities.validator.ts`      | The Zod rules: lengths, ages, times, amounts and allowed values.                                                                |
| 5    | `src/services/activities.service.ts`          | Business rules: the sport must exist, the club comes from the logged-in user, picks 403 or 404 when PUT/DELETE matched nothing. |
| 6    | `src/repositories/activities.repository.ts`   | The Prisma queries. Activity, time slots and cost items are saved in one transaction. PUT/DELETE only match `id` + `clubId`.    |
| 7    | `src/services/activities.service.ts`          | `toActivityResponse()` turns the database record into the response DTO (`src/types/activities.types.ts`).                       |
| 8    | `src/middleware/errorHandler.ts`              | Any `AppError` or `ZodError` thrown along the way becomes a JSON error with the right status code.                              |

Errors always look like this:

```json
{
  "error": {
    "message": "Validation failed",
    "details": [
      {
        "field": "costItems.0.amount",
        "message": "Amount must be 0 or more with at most 2 decimals"
      }
    ]
  }
}
```

`details` is only there for validation errors (400).

The club's `contactName`, `contactPhone` and `contactEmail` in an activity can be `null` when the
club chose not to share them.

## Endpoints

Visitors without an account see a **preview** of the list (BPMN v3: the first two activities, the
rest blurred). The full list and the details need a login of any role; writing needs
`Authorization: Bearer <token>` of a club representative.

| Method | URL                   | Who                                     | Success |
| ------ | --------------------- | --------------------------------------- | ------- |
| GET    | `/api/sports`         | everyone                                | 200     |
| GET    | `/api/activities`     | everyone (visitors: preview of 2 items) | 200     |
| GET    | `/api/activities/:id` | any logged-in account                   | 200     |
| POST   | `/api/activities`     | club representative                     | 201     |
| PUT    | `/api/activities/:id` | representative of the activity's club   | 200     |
| DELETE | `/api/activities/:id` | representative of the activity's club   | 204     |

Other status codes: `400` invalid input or unknown sport, `401` no or invalid token, `403` activity
of another club or a blocked account, `404` activity (or child, with `childId`) not found.

To try the protected endpoints locally, log in as the demo representative (see
[auth.md](auth.md)), or print a token for it:

```bash
TOKEN=$(npm run -s token:dev -- vertegenwoordiger@demo-club.nl)
```

### GET /api/sports

```json
{
  "data": [
    { "id": 4, "name": "Basketbal" },
    { "id": 5, "name": "Judo" },
    { "id": 3, "name": "Tennis" },
    { "id": 1, "name": "Voetbal" },
    { "id": 2, "name": "Zwemmen" }
  ]
}
```

### Managing sports (administrators)

Clubs pick a sport for each activity, and parents pick a child's favourite sports from the same
list (they filter the activity list with them). Only administrators change the list:

| Method | URL                     | Body / result                                                          |
| ------ | ----------------------- | ---------------------------------------------------------------------- |
| POST   | `/api/admin/sports`     | `{ "name": "Hockey" }` -> `201` with `{ id, name }`                    |
| PUT    | `/api/admin/sports/:id` | `{ "name": "Zaalvoetbal" }` -> `200`; the new name shows up everywhere |
| DELETE | `/api/admin/sports/:id` | `204`                                                                  |

- The name is trimmed, 2 to 100 characters, and unique (`409 A sport with this name already
exists`, also with other casing).
- A sport that activities still use can't be deleted: `409 This sport is used by activities...`.
  The foreign key decides (`Restrict`), so no activity is ever left without a sport. Change those
  activities to another sport first, or rename the sport instead.
- Deleting an unused sport removes it from children's favourite sports (cascade); the children
  stay.
- Others get `401` (no token, or a token of another role). Unknown id: `404`.

### POST /api/activities: create an activity with time slots and cost items

- `schedules` is required: 1 to 14 weekly time slots. Each slot is within one day (`startTime`
  before `endTime`). Two slots on the same day may not overlap; slots that only touch
  (17:00–18:00 and 18:00–19:00) are fine.
- `costItems` is required, and `[]` means the activity is free.
- A `clubId` in the body is ignored: the club is always the one of the logged-in representative.

```bash
curl -X POST http://localhost:3000/api/activities \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{
    "name": "Zwemles A-diploma",
    "description": "Zwemles voor beginners in een klein groepje.",
    "sportId": 2,
    "minAge": 5,
    "maxAge": 8,
    "locationType": "INDOOR",
    "location": "Zwembad De Tongelreep, Eindhoven",
    "schedules": [
      { "dayOfWeek": "SATURDAY", "startTime": "09:00", "endTime": "09:45" },
      { "dayOfWeek": "WEDNESDAY", "startTime": "16:00", "endTime": "16:45" }
    ],
    "costItems": [
      { "type": "Inschrijfgeld", "amount": "20.00", "frequency": "ONE_TIME" },
      { "type": "Contributie", "amount": "32.50", "frequency": "MONTHLY" },
      { "type": "Zwemkleding", "amount": "12.95", "frequency": "YEARLY" }
    ]
  }'
```

Response `201`. This is also the shape of every activity in the other responses:

```json
{
  "id": 1,
  "name": "Zwemles A-diploma",
  "description": "Zwemles voor beginners in een klein groepje.",
  "sport": { "id": 2, "name": "Zwemmen" },
  "club": {
    "id": 1,
    "name": "Demo Sportclub Eindhoven",
    "address": "Stratumsedijk 1, 5611 NA Eindhoven",
    "contactName": "Demo Vertegenwoordiger",
    "contactPhone": "040 123 4567",
    "contactEmail": "info@demo-club.nl"
  },
  "minAge": 5,
  "maxAge": 8,
  "locationType": "INDOOR",
  "location": "Zwembad De Tongelreep, Eindhoven",
  "schedules": [
    { "id": 2, "dayOfWeek": "WEDNESDAY", "startTime": "16:00", "endTime": "16:45" },
    { "id": 1, "dayOfWeek": "SATURDAY", "startTime": "09:00", "endTime": "09:45" }
  ],
  "costItems": [
    { "id": 1, "type": "Inschrijfgeld", "amount": "20.00", "frequency": "ONE_TIME" },
    { "id": 2, "type": "Contributie", "amount": "32.50", "frequency": "MONTHLY" },
    { "id": 3, "type": "Zwemkleding", "amount": "12.95", "frequency": "YEARLY" }
  ],
  "approvalStatus": "APPROVED",
  "reviewNote": null,
  "createdAt": "2026-11-15T10:30:00.000Z",
  "updatedAt": "2026-11-15T10:30:00.000Z"
}
```

`schedules` is sorted from Monday to Sunday, then by start time.

### GET /api/activities

Optional query parameters:

| Parameter  | Meaning                                                           | Default |
| ---------- | ----------------------------------------------------------------- | ------- |
| `sportId`  | Only activities of this sport                                     | –       |
| `clubId`   | Only activities of this club                                      | –       |
| `age`      | Only activities where `minAge <= age <= maxAge`. Nothing is saved | –       |
| `childId`  | Parent only: the age and favourite sports of this own child       | –       |
| `page`     | Page number, starting at 1                                        | 1       |
| `pageSize` | Items per page, at most 50                                        | 20      |

`GET /api/activities?age=6&sportId=2`

```json
{
  "data": [{ "id": 1, "name": "Zwemles A-diploma", "...": "same shape as above" }],
  "pagination": { "page": 1, "pageSize": 20, "total": 1, "totalPages": 1 },
  "preview": false
}
```

**Visitors (no token): a preview.** The filters work, but `page` and `pageSize` are ignored: the
response always holds the first 2 matching activities (`PREVIEW_SIZE` in `activities.service.ts`),
with `"preview": true` and `pagination: { "page": 1, "pageSize": 2, "total": <all matches> }`. The
frontend shows the rest as blurred cards with "Sign up to see more". The other activities never
leave the server, so the blur hides something for real. A token that is sent must be valid: an
expired or broken one is a `401`, not a silent preview.

**For one child: `childId`.** With a parent token, `?childId=3` filters on that child's age (worked
out from the birth year and month) and on their favourite sports (any of them). A child without
favourites sees every sport. A `sportId` in the same request wins over the favourites, so a parent
can still look at another sport. `childId` can't be combined with `age` (`400`). Another parent's
child is a `404`; without a parent token it is a `401`.

### GET /api/activities/:id

Needs a login (any role): a visitor is asked to sign up first, so this is a `401` without a token.
Returns one activity in the shape above, or `404 { "error": { "message": "Activity not found" } }`.

### PUT /api/activities/:id

Send the **complete** activity, with the same body as POST. It is saved as a new `PENDING` version,
so time slots and cost items are **replaced**, not merged:

- The response has only the time slots and cost items in your request, with new ids.
- To keep one, include it again. To remove all cost items (free activity), send `"costItems": []`.
- A version that was still waiting for a review (or was sent back or rejected) is deleted. The
  approved version stays until the administrator decides (see
  [admin.md](admin.md#rejecting-a-change-to-an-approved-activity)).

This happens in one transaction, so if anything fails, nothing changes. Response `200` with the
updated activity; its `updatedAt` is the time of this change. A representative of another club gets
`403`.

### DELETE /api/activities/:id

Deletes the activity with its versions, time slots and cost items, and the saved entries and
interests of parents for it. Response `204` with no body.

## Costs: why there is no total

Each cost item is returned with its own frequency. We do not add them up, because
"€20 one time + €32.50 per month + €12.95 per year" is not one meaningful number. The frontend shows
the items separately.

Amounts are `DECIMAL` in MySQL and strings like `"32.50"` in JSON. They are never converted to a
JavaScript `number`, because numbers can't store most decimals exactly (`0.1 + 0.2 !== 0.3`). The
API accepts both `"32.50"` and `32.5` as input.

## Tests

Two kinds of tests:

- `tests/activities.test.ts` calls the API and uses the real `local_heroes_test` database. It empties
  the tables before each test. It covers saving activities with time slots (sorting, overlaps) and
  cost items, the age and sport filters
  (including the boundary ages), pagination, validation errors, the unknown-sport check, 401s, that
  one club cannot change or delete another club's activity, and that the database CHECK constraints
  refuse bad rows.
- `tests/activities.service.test.ts` tests only the service's decisions. The repositories are
  replaced by mocks (`vi.mock`), so no database query runs. It checks which club the activity is
  saved under, and when the service answers 400, 403 or 404.

## Assumptions and missing pieces

- **Login.** A representative logs in with `POST /api/auth/login` (see
  [auth.md](auth.md)); `requireClubRepresentative` checks the token and loads the representative
  and their club from the database. The club is never taken from the token or the request. A
  representative with a temporary password gets `403` until it is changed.
- **The club's own view.** `GET /api/me/club/activities` lists all of the club's activities, also
  `PENDING`, `NEEDS_CHANGES` and `REJECTED` ones, which the public endpoints hide.
- **Clubs and representatives** are described in [clubs.md](clubs.md).
- **Reviewing.** New and changed activities are `PENDING`. The public endpoints only show
  activities with an approved version, no change waiting for a review, and a club that is
  `APPROVED` too; anything else is a `404`.
  Administrators approve, reject or send them back with a note (`NEEDS_CHANGES`), see
  [admin.md](admin.md). `reviewNote` in the response is that note (`null` otherwise); the club
  sees it in `GET /api/me/club/activities`. Editing the activity sends it back to `PENDING` and
  clears the note. Editing an `APPROVED` activity keeps its approved version; if the change is
  rejected, parents see that version again (the club sees `REJECTED` and the note), and if it is
  approved, the old version is deleted (see
  [admin.md](admin.md#rejecting-a-change-to-an-approved-activity)).
- **Free activity** = an empty `costItems` list.
- **One or more weekly time slots** per activity, each within one day (`startTime` before `endTime`).
  No dates, holidays or exceptions yet.
- **Cost frequencies** are `ONE_TIME`, `MONTHLY` and `YEARLY` only, as agreed with the stakeholder
  in December 2026. A per-session price (strippenkaart) can't be entered. The migration
  `*_align_activities_with_erd` turned existing `ONCE` and `PER_SESSION` items into `ONE_TIME` and
  the old fixed cost types into Dutch text (`Contributie`, `Inschrijfgeld`, `Materiaal`, `Overig`).
- **API messages are in English**, like the existing errors. The frontend shows Dutch text to users.
  Sport names are Dutch because they come straight from the database.

## Following this pattern

1. **Schema.** Add your models to `database/schema.prisma`, then run
   `npm run db:migrate -- --name <what_changed>`. Commit the new folder in `database/migrations/`.
2. **Repository.** Put only Prisma calls here. Use a shared `include` so every query returns the same shape.
   Take input as a type from `src/types/`, not from the validator. When a write may only touch the
   user's own rows, put the owner in the `where` (`{ id, clubId }`), so the check and the write are one
   operation.
3. **Validator.** Write a Zod schema per input (body, query, params). Use `z.enum(PrismaEnum)` for
   fixed values, and `.refine()` for rules that compare two fields.
4. **Types.** Define the repository input type and the response DTOs. Never send Prisma records
   straight to the client.
5. **Service.** Put the business rules here (existence checks, ownership) and map records to DTOs.
   Throw `AppError(status, message)` for expected problems.
6. **Controller.** Parse the input, call the service, send the result. Nothing else.
7. **Routes.** Add `requireClubRepresentative` (or a future middleware for other roles) to write routes.
   Register the router in `src/routes/index.ts`.
8. **Tests.** Copy the `beforeEach` from `tests/activities.test.ts` and test the happy path,
   validation, and who may do what. Put service rules in a separate unit test with mocked repositories.
9. **Database rules.** For rules the database must also enforce, add CHECK constraints in a
   migration made with `npm run db:migrate -- --create-only --name <name>`, then fill in the SQL.
