# Testing

```bash
docker compose up -d   # MySQL must be running
npm test               # all tests, once
npm run test:watch     # re-runs on save
```

## How the test setup works

- Tests use their own database, **`local_heroes_test`**, created by
  `database/docker-init/01-privileges.sh`. Your development data is never touched.
- `tests/helpers/global-setup.ts` runs `prisma migrate deploy` on the test database once before all
  tests, so it always has the latest migrations.
- `vitest.config.mts` sets the test env vars (`DB_NAME`, `JWT_SECRET`, `CORS_ORIGIN`) and runs test
  files **one after another** (`fileParallelism: false`), because they share one database.
- Each API test file empties the tables it uses in `beforeEach`, **child tables first** because of
  the foreign keys, and creates its own fixtures. Tests never depend on the seed or on each other.

## Two kinds of tests

| Kind               | File                              | What it proves                                                                                                                                            |
| ------------------ | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API tests          | `tests/<feature>.test.ts`         | The whole request through all layers and real MySQL, with Supertest: status codes, response shapes, what is stored, constraints, cascades, filters, races |
| Service unit tests | `tests/<feature>.service.test.ts` | Only the service's decisions. Repositories are replaced with `vi.mock(...)`, so no database runs                                                          |

Write API tests first; add a service unit test when the service makes decisions that are hard to
reach through the API (for example which club an activity is saved under, or 403 vs 404).

## What every feature must test

- **Happy path** for every endpoint, including the exact response shape and what is in the database.
- **Validation:** invalid body fields (400 with `details`), an invalid id in the URL (`abc` → 400).
- **Not found:** unknown ids (404), with the right message when several 404s are possible
  (`Child not found` vs `Activity not found`).
- **Who may do what:** no token (401), a token of another role (401), another club's data (403),
  another parent's child (404), and that nothing changed in the database after a refused request.
  Make tokens with `createParentToken` / `createRepresentativeToken` / `createAdministratorToken`
  and send them with `as(token).get(...)` from `tests/helpers/api.ts`.
- **Database rules:** unique constraints (409 or idempotent result), cascades on delete, CHECK
  constraints refusing bad rows.
- **Races** where two requests can collide (`Promise.all` with two identical requests).

Use fictional, Dutch-looking test data (`ouder@example.com`, `Voetbaltraining`). Each file starts
with a short comment listing what it covers; keep that list in step with the tests.

## Common problems

| Problem                                                                            | Fix                                                                                              |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `Property 'xyz' does not exist on type 'PrismaClient'` in typecheck                | The generated client is stale after a schema change from another branch: `npx prisma generate`   |
| "No test files found" plus a startup error, or `P1001 Can't reach database server` | MySQL isn't running: `docker compose up -d`. On WSL, Docker Desktop's WSL integration must be on |
| A test fails with a foreign key error in `beforeEach`                              | A new table isn't cleaned up, or not in child-first order                                        |
| Tests pass alone but fail together                                                 | A test depends on data from another test; create everything in `beforeEach` or in the test       |
| A test about dates (a child's age, "not in the future") fails in some months only  | Fix the date with `vi.useFakeTimers({ toFake: ['Date'], now: ... })`, see `children.test.ts`     |
| `sport.deleteMany()` fails with a foreign key error                                | Another file's activities still use the sport; upsert the sports you need instead of deleting    |
| `prisma migrate dev` fails with `UPDATE command denied`                            | See the note in the README (old Docker volume)                                                   |
