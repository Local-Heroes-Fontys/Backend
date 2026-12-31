# API overview

Every endpoint on one page. The base URL is `/api`. Request and response details are in the
feature docs. All errors use the shape in [architecture.md](architecture.md#errors).

**Who:** _public_ = no token needed. The others need `Authorization: Bearer <token>` from a login
(see [auth.md](auth.md)) of that role: _parent_, _representative_ (club representative) or
_administrator_. Under `/me` the owner always comes from the token, so a parent or club only ever
reaches its own data. A token of the wrong role gives `401`; a representative who still has a
temporary password gets `403` everywhere except `/auth/me` and `/auth/password`.

| Method | URL                                                                 | Who                         | Success   | Doc                                                        |
| ------ | ------------------------------------------------------------------- | --------------------------- | --------- | ---------------------------------------------------------- |
| GET    | `/health`                                                           | public                      | 200 / 503 | –                                                          |
| POST   | `/auth/parents/signup`                                              | public                      | 201       | [auth](auth.md)                                            |
| POST   | `/auth/login` (every role; the email decides)                       | public                      | 200       | [auth](auth.md)                                            |
| GET    | `/auth/me`                                                          | any logged-in               | 200       | [auth](auth.md)                                            |
| PUT    | `/auth/password`                                                    | any logged-in               | 204       | [auth](auth.md)                                            |
| GET    | `/sports`                                                           | public                      | 200       | [activities](activities.md#get-apisports)                  |
| GET    | `/activities?sportId&clubId&age&childId&page&pageSize`              | public (visitors: preview)  | 200       | [activities](activities.md#get-apiactivities)              |
| GET    | `/activities/:id`                                                   | any logged-in               | 200       | [activities](activities.md)                                |
| POST   | `/activities`                                                       | representative              | 201       | [activities](activities.md)                                |
| PUT    | `/activities/:id`                                                   | representative of that club | 200       | [activities](activities.md)                                |
| DELETE | `/activities/:id`                                                   | representative of that club | 204       | [activities](activities.md)                                |
| GET    | `/clubs?page&pageSize`                                              | public                      | 200       | [clubs](clubs.md)                                          |
| GET    | `/clubs/:id`                                                        | public                      | 200       | [clubs](clubs.md)                                          |
| GET    | `/funds`                                                            | public                      | 200       | [funds](funds.md)                                          |
| GET    | `/funds/:id`                                                        | public                      | 200       | [funds](funds.md)                                          |
| POST   | `/statistics/events` (records nothing for clubs and administrators) | public                      | 201       | [statistics](statistics.md)                                |
| GET    | `/eligibility-questionnaire`                                        | parent                      | 200       | [parents](parents-and-children.md)                         |
| POST   | `/eligibility-questionnaire`                                        | parent                      | 200       | [parents](parents-and-children.md)                         |
| GET    | `/me/profile`                                                       | parent                      | 200       | [parents](parents-and-children.md)                         |
| PUT    | `/me/profile`                                                       | parent                      | 200       | [parents](parents-and-children.md)                         |
| GET    | `/me/children`                                                      | parent                      | 200       | [parents](parents-and-children.md#children)                |
| GET    | `/me/children/:id`                                                  | parent                      | 200       | [parents](parents-and-children.md#children)                |
| POST   | `/me/children`                                                      | parent                      | 201       | [parents](parents-and-children.md#children)                |
| PUT    | `/me/children/:id`                                                  | parent                      | 200       | [parents](parents-and-children.md#children)                |
| DELETE | `/me/children/:id`                                                  | parent                      | 204       | [parents](parents-and-children.md#children)                |
| GET    | `/me/children/:childId/saved-activities`                            | parent                      | 200       | [parents](parents-and-children.md#saved-activities)        |
| PUT    | `/me/children/:childId/saved-activities/:activityId`                | parent                      | 201 / 200 | [parents](parents-and-children.md#saved-activities)        |
| DELETE | `/me/children/:childId/saved-activities/:activityId`                | parent                      | 204       | [parents](parents-and-children.md#saved-activities)        |
| GET    | `/me/interests`                                                     | parent                      | 200       | [interests](interests.md)                                  |
| POST   | `/me/interests`                                                     | parent                      | 201       | [interests](interests.md)                                  |
| DELETE | `/me/interests/:id`                                                 | parent                      | 204       | [interests](interests.md)                                  |
| GET    | `/me/club`                                                          | representative              | 200       | [clubs](clubs.md)                                          |
| PUT    | `/me/club`                                                          | representative              | 200       | [clubs](clubs.md)                                          |
| GET    | `/me/club/activities?approvalStatus&page&pageSize`                  | representative              | 200       | [clubs](clubs.md)                                          |
| GET    | `/me/club/interests?status&activityId&page&pageSize`                | representative              | 200       | [interests](interests.md)                                  |
| PUT    | `/me/club/interests/:id/status`                                     | representative              | 200       | [interests](interests.md)                                  |
| GET    | `/admin/clubs?approvalStatus&page&pageSize`                         | administrator               | 200       | [admin](admin.md)                                          |
| GET    | `/admin/clubs/:id`                                                  | administrator               | 200       | [admin](admin.md)                                          |
| POST   | `/admin/clubs`                                                      | administrator               | 201       | [clubs](clubs.md)                                          |
| POST   | `/admin/clubs/:id/representatives`                                  | administrator               | 201       | [clubs](clubs.md)                                          |
| PUT    | `/admin/clubs/:id/approval-status`                                  | administrator               | 200       | [admin](admin.md)                                          |
| PUT    | `/admin/clubs/:id/blocked`                                          | administrator               | 200       | [admin](admin.md)                                          |
| GET    | `/admin/activities?approvalStatus&sportId&clubId&age&page&pageSize` | administrator               | 200       | [admin](admin.md)                                          |
| GET    | `/admin/activities/:id`                                             | administrator               | 200       | [admin](admin.md)                                          |
| PUT    | `/admin/activities/:id/approval-status` (409 when it changed)       | administrator               | 200       | [admin](admin.md)                                          |
| GET    | `/admin/parents?email&blocked&page&pageSize`                        | administrator               | 200       | [admin](admin.md)                                          |
| PUT    | `/admin/parents/:id/blocked`                                        | administrator               | 200       | [admin](admin.md)                                          |
| POST   | `/admin/funds`                                                      | administrator               | 201       | [funds](funds.md)                                          |
| PUT    | `/admin/funds/:id`                                                  | administrator               | 200       | [funds](funds.md)                                          |
| DELETE | `/admin/funds/:id`                                                  | administrator               | 204       | [funds](funds.md)                                          |
| GET    | `/admin/statistics/overview?month`                                  | administrator               | 200       | [statistics](statistics.md)                                |
| GET    | `/admin/statistics/demand?month`                                    | administrator               | 200       | [statistics](statistics.md)                                |
| GET    | `/admin/statistics/clubs?month`                                     | administrator               | 200       | [statistics](statistics.md)                                |
| GET    | `/admin/statistics/clubs/:id?month`                                 | administrator               | 200       | [statistics](statistics.md)                                |
| GET    | `/admin/statistics/funding?month`                                   | administrator               | 200       | [statistics](statistics.md)                                |
| GET    | `/admin/statistics/offer` (today)                                   | administrator               | 200       | [statistics](statistics.md)                                |
| GET    | `/admin/statistics/reports/club/:id?month` (hides 1-4)              | administrator               | 200       | [statistics](statistics.md)                                |
| GET    | `/admin/statistics/reports/demand?month` (hides 1-4)                | administrator               | 200       | [statistics](statistics.md)                                |
| POST   | `/admin/sports`                                                     | administrator               | 201       | [activities](activities.md#managing-sports-administrators) |
| PUT    | `/admin/sports/:id`                                                 | administrator               | 200       | [activities](activities.md#managing-sports-administrators) |
| DELETE | `/admin/sports/:id` (409 while activities use it)                   | administrator               | 204       | [activities](activities.md#managing-sports-administrators) |

`GET /health` returns `{ "status": "ok", "database": "up" }`, or `503` with `"degraded"`/`"down"`
when MySQL can't be reached.

## Shapes used everywhere

- Simple list: `{ "data": [...] }`
- Paginated list: `{ "data": [...], "pagination": { "page", "pageSize", "total", "totalPages" } }`,
  `page` from 1, `pageSize` 1 to 50 (default 20).
- Ids in the URL are positive integers; anything else gives `400`.
- Dates are ISO 8601 strings in UTC (`"2026-11-23T10:58:11.000Z"`). Amounts are strings (`"32.50"`).

Postman collections for most endpoints are in `postman/`. Keep them in step when you add or change
an endpoint.
