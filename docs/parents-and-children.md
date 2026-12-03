# Parents, children and saved activities

A parent creates an account, adds their children and saves activities per child. There is **no
parent login yet**: the parent is taken from the URL (`/api/parents/:parentId/...`). See
[architecture.md](architecture.md#authentication-and-ownership) for what must change when login is
added.

## The data

```text
Parent 1 ──── * Child 1 ──── * SavedActivity * ──── 1 Activity
```

| Table              | Notes                                                                                      |
| ------------------ | ------------------------------------------------------------------------------------------ |
| `parents`          | `email` unique (trimmed, lowercased). `passwordHash` is scrypt (see [clubs.md](clubs.md)). |
| `children`         | `birthYear` only, never a date of birth. `name` optional: `null` means "not shared".       |
| `saved_activities` | Primary key `(childId, activityId)`: an activity is saved at most once per child.          |

Deletes cascade: deleting a parent deletes their children; deleting a child or an activity deletes
the saved entries. No data about a child is left behind.

A parent can also show **interest** in an activity, so the club gets in touch. That is a separate
feature: see [interests.md](interests.md).

## Endpoints

| Method | URL                                                                     | Success   |
| ------ | ----------------------------------------------------------------------- | --------- |
| POST   | `/api/parents`                                                          | 201       |
| GET    | `/api/parents/:parentId/children`                                       | 200       |
| GET    | `/api/parents/:parentId/children/:id`                                   | 200       |
| POST   | `/api/parents/:parentId/children`                                       | 201       |
| PUT    | `/api/parents/:parentId/children/:id`                                   | 200       |
| DELETE | `/api/parents/:parentId/children/:id`                                   | 204       |
| GET    | `/api/parents/:parentId/children/:childId/saved-activities`             | 200       |
| PUT    | `/api/parents/:parentId/children/:childId/saved-activities/:activityId` | 201 / 200 |
| DELETE | `/api/parents/:parentId/children/:childId/saved-activities/:activityId` | 204       |

Other status codes: `400` invalid input or id, `404` parent, child or activity not found, `409`
email already registered.

### POST /api/parents

```json
{ "email": "ouder@example.com", "password": "een-goed-wachtwoord" }
```

Response `201`: `{ "id": 1, "email": "ouder@example.com" }`. The password follows `passwordSchema`
(8 to 128 characters, not only spaces). Two registrations with the same email at the same time
still give one account and one `409` (the unique index decides).

### Children

Body for POST and PUT (PUT replaces both fields):

```json
{ "name": "Sam", "birthYear": 2017 }
```

- `name`: optional, at most 100 characters. Missing, `null`, `""` and `"   "` are all stored as `null`.
- `birthYear`: a child is 0 to 18 years old, counted in calendar years. The limits move along with
  the current year.
- A `parentId` in the body is ignored: the child always belongs to the parent in the URL.

Response: `{ "id": 3, "name": "Sam", "birthYear": 2017 }`. The list is `{ "data": [...] }`, oldest
child record first (by id).

`404 Parent not found` for an unknown parent on list and create; `404 Child not found` for an
unknown child **and** for a child of another parent (so the API never reveals that it exists).

### Saved activities

`PUT .../saved-activities/:activityId` saves the activity for the child. There is no body.

- First save: `201`. Saving again: `200` with the same entry and the **first** `savedAt`. Two saves
  at the same moment still give one row.
- `404 Parent not found`, `404 Child not found` (also for another parent's child),
  `404 Activity not found`.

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
first (ties by activity id).

`DELETE .../saved-activities/:activityId` gives `204`, or
`404 This activity is not saved for this child`.

## Files

| Layer      | Parents                                      | Children                 | Saved activities                                                |
| ---------- | -------------------------------------------- | ------------------------ | --------------------------------------------------------------- |
| Routes     | `parents.routes.ts`                          | `children.routes.ts`     | `savedActivities.routes.ts`                                     |
| Validator  | `parents.validator.ts`                       | `children.validator.ts`  | `savedActivities.validator.ts` (extends `parentIdParamsSchema`) |
| Service    | `parents.service.ts`                         | `children.service.ts`    | `savedActivities.service.ts` (reuses `toActivityResponse`)      |
| Repository | `parents.repository.ts`                      | `children.repository.ts` | `savedActivities.repository.ts` (reuses `activityInclude`)      |
| Tests      | `parents.test.ts`, `parents.service.test.ts` | `children.test.ts`       | `savedActivities.test.ts`                                       |

## Not part of these features yet

- Parent login, and checking that the logged-in parent is the `:parentId` in the URL.
- Changing a parent's email or password, deleting a parent account through the API.
