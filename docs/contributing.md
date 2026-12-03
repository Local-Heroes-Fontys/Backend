# Contributing

## Branches and pull requests

```text
main   ← releases, only from dev
dev    ← the stable integration branch; every PR goes here
feature/<short-name>  ← your work, branched from dev
```

1. Pick or create an issue with the **Task** template (description, acceptance criteria).
2. `git switch dev && git pull`, then `git switch -c feature/<short-name>`.
3. Build the feature by copying the closest existing one (see [activities.md](activities.md#following-this-pattern)).
4. Before you push, run all checks:
   ```bash
   npm run typecheck && npm run lint && npm run format:check && npm test
   ```
5. Merge the latest `dev` into your branch if it moved, and run the checks again.
6. Open a PR into **`dev`**, fill in the PR template, link the issue (`Closes #12`).
7. At least one other team member reviews. Process the feedback in new commits on the same branch.

Keep a PR to one feature or fix. Unrelated changes (formatting other files, a different feature,
local config) go in their own PR.

## Commit messages

Imperative and specific, like the history on `dev`:

- Good: `Add saved activity routes`, `Return 201 when an activity is saved the first time`
- Not: `I added the routes`, `fixes`, `update`

## Review checklist

Use this when you review a PR, and on your own code before you ask for a review. Compare against
`dev`: `git diff origin/dev...HEAD`.

**Scope**

- [ ] Only files that belong to this feature changed; no unrelated changes or leftover debug code.
- [ ] A schema change comes with exactly one new migration, and no existing migration is edited.

**Consistency with the existing features**

- [ ] Same layers and file names as the other features (`<feature>.<layer>.ts`), imports as namespaces.
- [ ] Existing schemas and helpers are reused (`idParamsSchema`, `paginationQuerySchema`,
      `passwordSchema`, `emailSchema`, `optionalText`, `toActivityResponse`, `activityInclude`,
      `visibleToParentsWhere`), not written again.
- [ ] Every non-public route has a `require*` middleware (a public route that shows more to a
      logged-in user uses `optionalAccount`, like `GET /api/activities`); the owner comes from the token
      (`getParent(req)`, `getClubRepresentative(req)`), never from the URL or body.
- [ ] Status codes follow the rules: 201 create, 200 read/update, 204 delete.
- [ ] The same situation gives the same error as elsewhere (another parent's child is
      `Child not found` everywhere).
- [ ] Response shapes match: `{ data }` lists, `{ data, pagination }` paginated lists, DTOs mapped in
      the service.

**Correctness and safety**

- [ ] Every input is validated with Zod in the controller.
- [ ] Ownership is checked in the query, and another user's data gives 403/404 as described in
      [architecture.md](architecture.md#authentication-and-ownership).
- [ ] No password hash or internal error reaches the client.
- [ ] Races are handled by the database (unique constraint + `P2002`), not only by a check before
      the write.
- [ ] Queries load only what is needed (no `include` of relations just to check that a row exists).

**Tests and docs**

- [ ] Tests cover what [testing.md](testing.md#what-every-feature-must-test) lists.
- [ ] Feature doc, `docs/api-overview.md`, the Postman collection and the **Status** in `CLAUDE.md`
      are updated.

## Mistakes we have seen in reviews

These came up in real PRs. Check for them first.

| Mistake                                                                                  | Instead                                                                                  |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| A Zod schema rewritten that already exists in another validator                          | Import and `.extend()` it                                                                |
| Loading a full record with all relations only to check that it exists                    | A small query with `select: { id: true }`, or let the foreign key fail and map the error |
| Returning only ids in a list the frontend must show (forcing one extra request per item) | Return the data the screen needs, in the same DTO shape as elsewhere                     |
| 200 when something was created                                                           | 201 for create; idempotent `PUT` gives 201 the first time, 200 after                     |
| A different 404 message than the other features for the same situation                   | Check how the closest feature answers and do the same                                    |
| A stale Prisma Client making typecheck fail on the reviewer's machine                    | `npx prisma generate` after pulling a schema change                                      |
