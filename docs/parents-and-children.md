# Parents, children and saved activities

A parent creates an account, adds their children and saves activities per child. Sign-up and
login are in [auth.md](auth.md). Everything here is under `/api/me` and needs a parent's token: the
parent always comes from the token, so a parent can only reach their own children.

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

All need `Authorization: Bearer <parent token>`.

| Method | URL                                                      | Success   |
| ------ | -------------------------------------------------------- | --------- |
| GET    | `/api/me/children`                                       | 200       |
| GET    | `/api/me/children/:id`                                   | 200       |
| POST   | `/api/me/children`                                       | 201       |
| PUT    | `/api/me/children/:id`                                   | 200       |
| DELETE | `/api/me/children/:id`                                   | 204       |
| GET    | `/api/me/children/:childId/saved-activities`             | 200       |
| PUT    | `/api/me/children/:childId/saved-activities/:activityId` | 201 / 200 |
| DELETE | `/api/me/children/:childId/saved-activities/:activityId` | 204       |

Other status codes: `400` invalid input or id, `401` no or invalid parent token, `404` child or
activity not found.

### Children

Body for POST and PUT (PUT replaces both fields):

```json
{ "name": "Sam", "birthYear": 2017 }
```

- `name`: optional, at most 100 characters. Missing, `null`, `""` and `"   "` are all stored as `null`.
- `birthYear`: a child is 0 to 18 years old, counted in calendar years. The limits move along with
  the current year.
- A `parentId` in the body is ignored: the child always belongs to the logged-in parent.

Response: `{ "id": 3, "name": "Sam", "birthYear": 2017 }`. The list is `{ "data": [...] }`, oldest
child record first (by id).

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
the change. The saved entry itself stays, so it comes back then.

`DELETE .../saved-activities/:activityId` gives `204`, or
`404 This activity is not saved for this child`.

## Files

| Layer      | Children                 | Saved activities                                           |
| ---------- | ------------------------ | ---------------------------------------------------------- |
| Routes     | `children.routes.ts`     | `savedActivities.routes.ts`                                |
| Validator  | `children.validator.ts`  | `savedActivities.validator.ts`                             |
| Service    | `children.service.ts`    | `savedActivities.service.ts` (reuses `toActivityResponse`) |
| Repository | `children.repository.ts` | `savedActivities.repository.ts` (reuses `activityInclude`) |
| Tests      | `children.test.ts`       | `savedActivities.test.ts`                                  |

Parent sign-up and login are in `auth.*.ts` (see [auth.md](auth.md)); both routers use
`requireParent`.

## Not part of these features yet

- Changing a parent's email, deleting a parent account through the API.
