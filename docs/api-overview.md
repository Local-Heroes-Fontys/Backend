# API overview

Every endpoint on one page. The base URL is `/api`. Request and response details are in the
feature docs. All errors use the shape in [architecture.md](architecture.md#errors).

**Who:** _public_ = no token needed. _representative_ = `Authorization: Bearer <token>` of a club
representative (`npm run token:dev -- <email>` locally). _administrator_ = the same with an
administrator's token. _parent (URL)_ = the parent is taken from
the URL; there is no parent login yet.

| Method | URL                                                                 | Who                                      | Success   | Doc                                                 |
| ------ | ------------------------------------------------------------------- | ---------------------------------------- | --------- | --------------------------------------------------- |
| GET    | `/health`                                                           | public                                   | 200 / 503 | –                                                   |
| GET    | `/sports`                                                           | public                                   | 200       | [activities](activities.md#get-apisports)           |
| GET    | `/activities?sportId&clubId&age&page&pageSize`                      | public                                   | 200       | [activities](activities.md#get-apiactivities)       |
| GET    | `/activities/:id`                                                   | public                                   | 200       | [activities](activities.md)                         |
| POST   | `/activities`                                                       | representative                           | 201       | [activities](activities.md)                         |
| PUT    | `/activities/:id`                                                   | representative of that club              | 200       | [activities](activities.md)                         |
| DELETE | `/activities/:id`                                                   | representative of that club              | 204       | [activities](activities.md)                         |
| GET    | `/clubs?page&pageSize`                                              | public                                   | 200       | [clubs](clubs.md)                                   |
| GET    | `/clubs/:id`                                                        | public                                   | 200       | [clubs](clubs.md)                                   |
| POST   | `/clubs`                                                            | public (registers club + representative) | 201       | [clubs](clubs.md)                                   |
| PUT    | `/clubs/:id`                                                        | representative of that club              | 200       | [clubs](clubs.md)                                   |
| POST   | `/parents`                                                          | public (registers a parent)              | 201       | [parents](parents-and-children.md)                  |
| GET    | `/parents/:parentId/children`                                       | parent (URL)                             | 200       | [parents](parents-and-children.md#children)         |
| GET    | `/parents/:parentId/children/:id`                                   | parent (URL)                             | 200       | [parents](parents-and-children.md#children)         |
| POST   | `/parents/:parentId/children`                                       | parent (URL)                             | 201       | [parents](parents-and-children.md#children)         |
| PUT    | `/parents/:parentId/children/:id`                                   | parent (URL)                             | 200       | [parents](parents-and-children.md#children)         |
| DELETE | `/parents/:parentId/children/:id`                                   | parent (URL)                             | 204       | [parents](parents-and-children.md#children)         |
| GET    | `/parents/:parentId/children/:childId/saved-activities`             | parent (URL)                             | 200       | [parents](parents-and-children.md#saved-activities) |
| PUT    | `/parents/:parentId/children/:childId/saved-activities/:activityId` | parent (URL)                             | 201 / 200 | [parents](parents-and-children.md#saved-activities) |
| DELETE | `/parents/:parentId/children/:childId/saved-activities/:activityId` | parent (URL)                             | 204       | [parents](parents-and-children.md#saved-activities) |
| GET    | `/parents/:parentId/interests`                                      | parent (URL)                             | 200       | [interests](interests.md)                           |
| POST   | `/parents/:parentId/interests`                                      | parent (URL)                             | 201       | [interests](interests.md)                           |
| DELETE | `/parents/:parentId/interests/:id`                                  | parent (URL)                             | 204       | [interests](interests.md)                           |
| GET    | `/interests?status&activityId&page&pageSize`                        | representative (own club's interests)    | 200       | [interests](interests.md)                           |
| PUT    | `/interests/:id/status`                                             | representative of the activity's club    | 200       | [interests](interests.md)                           |
| GET    | `/funds`                                                            | public                                   | 200       | [funds](funds.md)                                   |
| GET    | `/funds/:id`                                                        | public                                   | 200       | [funds](funds.md)                                   |
| GET    | `/admin/clubs?approvalStatus&page&pageSize`                         | administrator                            | 200       | [admin](admin.md)                                   |
| GET    | `/admin/clubs/:id`                                                  | administrator                            | 200       | [admin](admin.md)                                   |
| PUT    | `/admin/clubs/:id/approval-status`                                  | administrator                            | 200       | [admin](admin.md)                                   |
| GET    | `/admin/activities?approvalStatus&sportId&clubId&age&page&pageSize` | administrator                            | 200       | [admin](admin.md)                                   |
| GET    | `/admin/activities/:id`                                             | administrator                            | 200       | [admin](admin.md)                                   |
| PUT    | `/admin/activities/:id/approval-status`                             | administrator                            | 200       | [admin](admin.md)                                   |
| POST   | `/admin/funds`                                                      | administrator                            | 201       | [funds](funds.md)                                   |
| PUT    | `/admin/funds/:id`                                                  | administrator                            | 200       | [funds](funds.md)                                   |
| DELETE | `/admin/funds/:id`                                                  | administrator                            | 204       | [funds](funds.md)                                   |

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
