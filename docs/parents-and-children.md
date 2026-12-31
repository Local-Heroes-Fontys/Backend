# Parents, children, saved activities and the Jeugdfonds questionnaire

A parent creates an account, adds their children (optional, BPMN v3 process 2), saves activities
per child and can do the Jeugdfonds eligibility questionnaire. Sign-up and login are in
[auth.md](auth.md). Everything here needs a parent's token: the parent always comes from the token,
so a parent can only reach their own data.

## The data

```text
Parent 1 ──── * Child 1 ──── * SavedActivity * ──── 1 Activity
                  │ 1
                  * ChildFavouriteSport * ──── 1 Sport
```

| Table                    | Notes                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------- |
| `parents`                | `email` unique (trimmed, lowercased), scrypt `passwordHash`. `name`, `phone` optional |
| `children`               | `birthYear` and `birthMonth`, never the day. `name` optional: `null` = "not shared"   |
| `child_favourite_sports` | Primary key `(childId, sportId)`; cascade with the child **and** the sport            |
| `saved_activities`       | Primary key `(childId, activityId)`: an activity is saved at most once per child      |

Deletes cascade: deleting a parent deletes their children; deleting a child or an activity deletes
the saved entries. No data about a child is left behind.

A parent can also show **interest** in an activity, so the club gets in touch. That is a separate
feature: see [interests.md](interests.md).

**Why the birth month.** The BPMN asks for the birth month and year so the activity list can be
filtered on the child's real age (an activity for 8-10 year olds). The day is never asked: the age
is worked out as if the birthday is on the first of the month (`childAge` in
`children.service.ts`). Children added before the month was asked have `birthMonth: null`; then only
the year counts, until the parent edits the child (PUT requires the month).

## Endpoints

All need `Authorization: Bearer <parent token>`.

| Method | URL                                                      | Success   |
| ------ | -------------------------------------------------------- | --------- |
| GET    | `/api/me/profile`                                        | 200       |
| PUT    | `/api/me/profile`                                        | 200       |
| GET    | `/api/me/children`                                       | 200       |
| GET    | `/api/me/children/:id`                                   | 200       |
| POST   | `/api/me/children`                                       | 201       |
| PUT    | `/api/me/children/:id`                                   | 200       |
| DELETE | `/api/me/children/:id`                                   | 204       |
| GET    | `/api/me/children/:childId/saved-activities`             | 200       |
| PUT    | `/api/me/children/:childId/saved-activities/:activityId` | 201 / 200 |
| DELETE | `/api/me/children/:childId/saved-activities/:activityId` | 204       |
| GET    | `/api/eligibility-questionnaire`                         | 200       |
| POST   | `/api/eligibility-questionnaire`                         | 200       |

Other status codes: `400` invalid input or id, `401` no or invalid parent token, `404` child or
activity not found.

### Profile (contact details)

The club "calls or emails" a parent who showed interest (BPMN v3, process 5), so a parent can share
a name and phone number. Both are optional and can also be sent at sign-up.

```json
{ "name": "Robin de Vries", "phone": "06 1234 5678" }
```

- `name`: 2 to 100 characters. `phone`: digits, spaces, dashes and brackets, optionally starting
  with `+`, at most 20 characters (the same rule as a club's phone number).
- PUT replaces both: a field you leave out, or send blank, becomes `null` ("not shared").
- An `email` or `id` in the body is ignored.

Response (also for GET): `{ "id": 1, "email": "ouder@example.com", "name": "Robin de Vries",
"phone": "06 1234 5678" }`. The same fields are in `GET /api/auth/me`.

### Children

Body for POST and PUT (PUT replaces everything, also the favourite sports):

```json
{ "name": "Sam", "birthYear": 2017, "birthMonth": 3, "favouriteSportIds": [1, 5] }
```

- `name`: optional, at most 100 characters. Missing, `null`, `""` and `"   "` are all stored as `null`.
- `birthYear`: a child is 0 to 18 years old, counted in calendar years. The limits move along with
  the current year.
- `birthMonth`: required, 1 (January) to 12, not later than the current month in the current year.
- `favouriteSportIds`: optional, at most 10 ids from `GET /api/sports`. A sport that doesn't exist
  is a `400`; the same id twice is stored once. Missing or `[]` = no preference.
- A `parentId` in the body is ignored: the child always belongs to the logged-in parent.

Response:

```json
{
  "id": 3,
  "name": "Sam",
  "birthYear": 2017,
  "birthMonth": 3,
  "age": 9,
  "favouriteSports": [{ "id": 5, "name": "Judo" }]
}
```

`age` is today's age. `favouriteSports` is sorted by name. The list is `{ "data": [...] }`, oldest
child record first (by id).

**Activities for a child.** `GET /api/activities?childId=3` (parent token) lists the activities for
that child's age and favourite sports; see [activities.md](activities.md#get-apiactivities).

`404 Child not found` for an unknown child **and** for a child of another parent (so the API never
reveals that it exists).

### Saved activities

`PUT .../saved-activities/:activityId` saves the activity for the child. There is no body.

- First save: `201`. Saving again: `200` with the same entry and the **first** `savedAt`. Two saves
  at the same moment still give one row.
- `404 Child not found` (also for another parent's child), `404 Activity not found` (also for an
  activity parents can't see, such as one that is still `PENDING`).

Response (the `activity` has the same shape as in `GET /api/activities`, see
[activities.md](activities.md)):

```json
{
  "savedAt": "2026-11-23T10:58:11.000Z",
  "activity": {
    "id": 1,
    "name": "Zwemles A-diploma",
    "sport": { "id": 2, "name": "Zwemmen" },
    "...": "..."
  }
}
```

`GET .../saved-activities` returns `{ "data": [...] }` with items in this shape, newest `savedAt`
first (ties by activity id). Only activities parents may see are listed: when a club changes a saved
activity, it goes back to `PENDING` and disappears from the list until an administrator approves
the change, or rejects it (parents then see the last approved version again). The saved entry
itself stays, so it comes back then.

`DELETE .../saved-activities/:activityId` gives `204`, or
`404 This activity is not saved for this child`.

### Jeugdfonds questionnaire

BPMN v3, process 1: a parent can check whether Jeugdfonds Sport & Cultuur may pay the contribution.
Only for logged-in parents (a visitor is asked to sign up first).

`GET /api/eligibility-questionnaire` returns the yes/no questions:

```json
{ "data": [{ "id": "livesInEindhoven", "question": "Woont uw gezin in de gemeente Eindhoven?" }] }
```

`POST /api/eligibility-questionnaire` with an answer for **every** question (`true`/`false`,
otherwise `400`):

```json
{ "answers": { "livesInEindhoven": true, "childAgeInRange": true, "lowIncome": true } }
```

Response `200` (nothing about the family is stored):

```json
{
  "eligible": true,
  "unmetQuestionIds": [],
  "message": "Uw kind komt waarschijnlijk in aanmerking voor Jeugdfonds Sport & Cultuur. ...",
  "funds": [{ "id": 1, "name": "...", "applicationLink": "https://...", "...": "..." }]
}
```

- **Eligible** when every answer is `true`; otherwise `unmetQuestionIds` lists the `false` ones and
  the message points to the other funds. `funds` is the fund list (see [funds.md](funds.md)), so the
  frontend can show how to apply.
- **The answers are never stored or logged.** They say something about a family's income, and the
  BPMN only needs the result on screen. Only _that_ a questionnaire was completed is counted, as a
  statistics event without answers, outcome or parent (metric F3, see
  [statistics.md](statistics.md)); an invalid answer (`400`) is not counted.
- **The questions are placeholders.** They live in `ELIGIBILITY_QUESTIONS` in
  `src/services/eligibility.service.ts`. Replace them with the real Jeugdfonds criteria there; the
  validator and the tests follow the list automatically. The result is only an indication:
  Jeugdfonds decides on the application.

## Files

| Layer      | Children                 | Saved activities                                           |
| ---------- | ------------------------ | ---------------------------------------------------------- |
| Routes     | `children.routes.ts`     | `savedActivities.routes.ts`                                |
| Validator  | `children.validator.ts`  | `savedActivities.validator.ts`                             |
| Service    | `children.service.ts`    | `savedActivities.service.ts` (reuses `toActivityResponse`) |
| Repository | `children.repository.ts` | `savedActivities.repository.ts` (reuses `activityInclude`) |
| Tests      | `children.test.ts`       | `savedActivities.test.ts`                                  |

The profile is in `parents.{routes,controller,service,repository}.ts` (`profile.test.ts`), the
questionnaire in `eligibility.*.ts` (`eligibility.test.ts`). Parent sign-up and login are in
`auth.*.ts` (see [auth.md](auth.md)). All these routers use `requireParent`.

## Not part of these features yet

- Changing a parent's email, deleting a parent account through the API.
- Accepting the privacy statement at sign-up (in the BPMN, not built yet).
- The real Jeugdfonds questions (placeholders now, see above).
