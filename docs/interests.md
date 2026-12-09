# Interests: a parent shows interest, the club follows up

A parent who likes an activity can tell the club: "I'm interested", optionally for one of their
children. The club sees who is interested and keeps track of the follow-up with a status.

## The data

```text
Parent 1 ──── * Interest * ──── 1 Activity
Child  0..1 ── * Interest
```

| Column       | Notes                                                                       |
| ------------ | --------------------------------------------------------------------------- |
| `parentId`   | Who is interested. Always the logged-in parent (from the token).            |
| `activityId` | Only activities parents can see (approved, of an approved unblocked club).  |
| `childId`    | Optional. `null` = interest without choosing a child. Must be the parent's. |
| `status`     | `NEW` → `CONTACTED` → `TRIAL_ARRANGED` or `NOT_A_MATCH`. Starts as `NEW`.   |
| `createdAt`  | When the parent showed interest.                                            |

- **One interest per parent, activity and child.** The same again is a `409`. The unique index
  `(parentId, activityId, childId)` decides when there is a child. MySQL allows several `NULL`s in a
  unique index, so for "no child" the service checks first. Two such requests at exactly the same
  moment could still create a duplicate; that is harmless (the club sees the parent twice).
- **Deletes cascade** from the parent, the child and the activity: no data about a family stays
  behind at the club.

## Privacy

Showing interest means the club gets the parent's **email**, **name** and **phone** (the last two
only if the parent shared them in their profile, see
[parents-and-children.md](parents-and-children.md#profile-contact-details)) and the child's **name**
(if shared), **birth year** and **age**, because the club has to get in touch and needs to know who
to expect (BPMN v3, process 5). Nothing else: not the parent's id, not the child's birth month (only
the age worked out from it), not the child's **favourite sports** (personal; they only filter the
activity list for the parent, and the repository doesn't even read them), not other children. The frontend should say
this before the parent confirms.

An interest is private family data, so someone else's interest is always a `404`, never a `403`:
for a parent asking about another parent's interest, and for a club asking about an interest in
another club's activity.

## Endpoints

| Method | URL                                 | Who                                   | Success |
| ------ | ----------------------------------- | ------------------------------------- | ------- |
| GET    | `/api/me/interests`                 | parent (own interests)                | 200     |
| POST   | `/api/me/interests`                 | parent                                | 201     |
| DELETE | `/api/me/interests/:id`             | parent (own interests)                | 204     |
| GET    | `/api/me/club/interests`            | club representative (own club's only) | 200     |
| PUT    | `/api/me/club/interests/:id/status` | representative of the activity's club | 200     |

Other status codes: `400` invalid input, `401` no or invalid token of the right role, `404` child,
activity or interest not found, `409` interest already shown.

### POST /api/me/interests

```json
{ "activityId": 12, "childId": 3 }
```

`childId` may be left out or `null`. A `status` in the body is ignored: a new interest is `NEW`.
Response `201`, the parent's view (also the shape of the parent's list):

```json
{
  "id": 7,
  "status": "NEW",
  "createdAt": "2026-12-03T10:15:00.000Z",
  "activity": {
    "id": 12,
    "name": "Voetbaltraining O10",
    "...": "same shape as GET /activities/:id"
  },
  "child": {
    "id": 3,
    "name": "Sam",
    "birthYear": 2017,
    "birthMonth": 3,
    "age": 9,
    "favouriteSports": [{ "id": 5, "name": "Judo" }]
  }
}
```

### GET /api/me/interests

`{ "data": [...] }`, newest first. Only for activities parents may see: an activity that is being
reviewed again (the club changed it) is left out until the administrator decides. After a
rejected change it comes back with the approved version. The club still sees the interest.

### DELETE /api/me/interests/:id

Withdraws the interest; the club no longer sees it. Response `204`.

### GET /api/me/club/interests

The interests in the activities of the logged-in representative's club, newest first. Paginated
(`page`, `pageSize`), with optional filters `status` (e.g. `?status=NEW` for who still needs a call)
and `activityId`.

```json
{
  "data": [
    {
      "id": 7,
      "status": "NEW",
      "createdAt": "2026-12-03T10:15:00.000Z",
      "activity": { "id": 12, "name": "Voetbaltraining O10" },
      "parent": { "email": "ouder@example.nl", "name": "Robin de Vries", "phone": "06 1234 5678" },
      "child": { "name": "Sam", "birthYear": 2017, "age": 9 }
    }
  ],
  "pagination": { "page": 1, "pageSize": 20, "total": 1, "totalPages": 1 }
}
```

### PUT /api/me/club/interests/:id/status

```json
{ "status": "CONTACTED" }
```

Any status may follow any other, also back to `NEW`. Response `200` with the club's view of the
interest.

## Files

`src/{routes,controllers,services,repositories,validators,types}/interests.*.ts`,
`tests/interests.test.ts`. Two routers in `interests.routes.ts`: `parentInterestRoutes` (mounted
under `/me/interests`, with `requireParent`) and `clubInterestRoutes` (under `/me/club/interests`,
with `requireClubRepresentative`).

## Not part of this feature yet

- **Notifying the club** (email) when a new interest arrives. The club has to look at the list.
- **A message from the parent** with the interest, or a note from the club with the status.
- **Matching the child's age** with the activity's `minAge`/`maxAge`. Not checked: the parent may
  ask about an activity for a sibling's age group, and the club decides.

A **blocked parent's** interests are hidden from the club (also for status updates) until an
administrator unblocks the parent; see [admin.md](admin.md#blocking).
