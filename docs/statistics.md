# Statistics: the admin dashboard

Administrators see how Local Heroes is used: visits, what families search for (and don't find),
how often clubs are shown, opened and contacted, and whether families find the financial help. The
business plan ("Local Heroes Admin Statistics Dashboard", Nov 2026) chose 13 metrics for the
first version; this feature builds them. The metric ids (R1, D5, K1, ...) are the plan's; the
Frontend keeps them in its code but never shows them, as users don't know them.

| Id     | Metric                                          | Source              |
| ------ | ----------------------------------------------- | ------------------- |
| R1     | Recorded visits (sessions, not people)          | events              |
| R3     | New parent accounts, accounts at the period end | `parents`           |
| D1, D2 | Searches per chosen sport and per age group     | events              |
| D5     | Searches with no or few (1-2) results, top list | events              |
| K1, K2 | Times shown in results, detail pages opened     | events              |
| C1     | Share of impressions opened from the results    | events              |
| C2     | Interests ("Toon interesse"), per opened page   | `interests`, events |
| F1, F4 | Funding page opened, clicks to a fund's link    | events              |
| F3     | Jeugdfonds questionnaire completed (no answers) | events              |
| S1-S3  | Clubs, live activities, review queue (today)    | the offer tables    |

## Privacy first

The business plan's rules, and how the code keeps them:

- **No person in an event.** `statistic_events` has no account, child, device, IP address or
  session id. A search stores the age searched for (also the age of the child "for this child"), a
  sport and the number of results; never the child or its favourite sports. The questionnaire
  stores that it was completed, not the answers or the outcome.
- **Only aggregates leave the server.** Every endpoint returns counts. A club sees nothing.
- **Small numbers are hidden in reports for outside the team.** The report endpoints turn 1 to 4
  into `{ "value": null, "hidden": true }` ("minder dan 5"). When exactly one part of a total is
  hidden, the next smallest part is hidden too, so it can't be worked out from the total
  (`hideSmallParts()`). The dashboard itself (administrators only) shows the real numbers.
- **Only parents and visitors count.** The events endpoint records nothing for a club
  representative or an administrator (they would skew the numbers while testing), nor for a
  user agent that looks like a robot. It still answers `201` with `{ "recorded": 0 }`, so the
  frontend never has to know.

## "Not measured" is never 0

Events only exist from the day recording started (the first row of `statistic_events`). Each
response says how much of its period was recorded:

- `collection`: `FULL`, `PARTIAL` (recording started during the period) or `NONE`.
- A count from events is `{ "value": null, "previous": null }` when nothing of the period was
  recorded. The frontend shows "Niet gemeten", not 0.
- `previous` (the comparison) is only filled when the earlier period was recorded in full; a
  comparison with half a month would look like growth.

Counts from the database's own tables (accounts, interests) are always numbers: those rows exist
from before recording started.

## Periods

- A period is a calendar month in **Europe/Amsterdam** time (`?month=2026-11`, default: the current
  month). MySQL in Docker has no time zone tables, so the conversion is done in
  `statisticsPeriods.service.ts` with `Intl` (summer time included).
- A running month ends at the moment of the request and is compared with **the same number of
  days** of the month before ("t.o.v. dezelfde dagen in november"). A month in the future is `400`.
- Weekly charts show the 12 weeks (Monday to Monday) up to the end of the period. A week cut off by
  the period end, or in which recording started, has `"partial": true`.
- The offer (S1-S3) is **today only**: earlier totals are not stored, and the current tables can't
  rebuild them. Historical offer numbers need daily snapshots (not built).

## The data

`StatisticEvent` (`statistic_events`): one row per event.

| Column                 | Notes                                                                                                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `type`                 | `VISIT`, `SEARCH`, `LISTING_IMPRESSION`, `DETAIL_VIEW`, `FUNDING_INFO_VIEW`, `FUND_LINK_CLICK`, `QUESTIONNAIRE_COMPLETED`                                                |
| `occurredAt`           | Set by the server, never by the client.                                                                                                                                  |
| `activityId`, `clubId` | For impressions and detail views. The club is looked up from the activity, never sent by the client.                                                                     |
| `sportId`              | The sport searched for, or the activity's approved sport.                                                                                                                |
| `fundId`               | For a fund link click.                                                                                                                                                   |
| `age`                  | Search only: the age searched for, 0-99.                                                                                                                                 |
| `resultCount`          | Search only: how many activities the search found.                                                                                                                       |
| `byFavouriteSports`    | Search only: "for this child" without a sport, so the child's favourites were used. Those searches count in the totals but not per sport (the favourites aren't stored). |
| `fromResults`          | Detail view only: opened from a results list (C1), or from a link or bookmark.                                                                                           |

The foreign keys are `ON DELETE SET NULL`: deleting a club, activity, sport or fund keeps its
events in the totals. Hand-written CHECK constraints in `*_add_statistic_events` keep the
type-specific columns on their own type (a search must have `resultCount` and
`byFavouriteSports`; only a search has an `age`; and so on).

**No contact clicks.** Parents don't see a club's phone or email; they reach a club only with
"Toon interesse", so C2 counts interests (the `interests` table, with the club's follow-up). The
first version had a `CONTACT_CLICK` type with a `channel`; `*_remove_contact_clicks` deletes those
events and the column, and the endpoint now answers `400` for that type.

Events are kept as rows for now. **Open decision:** how long raw events are kept (the plan
suggests aggregating them into daily totals); see "Not built yet".

## Endpoints

| Method | URL                                            | Who           | Success |
| ------ | ---------------------------------------------- | ------------- | ------- |
| POST   | `/api/statistics/events`                       | everyone      | 201     |
| GET    | `/api/admin/statistics/overview?month`         | administrator | 200     |
| GET    | `/api/admin/statistics/demand?month`           | administrator | 200     |
| GET    | `/api/admin/statistics/clubs?month`            | administrator | 200     |
| GET    | `/api/admin/statistics/clubs/:id?month`        | administrator | 200     |
| GET    | `/api/admin/statistics/funding?month`          | administrator | 200     |
| GET    | `/api/admin/statistics/offer`                  | administrator | 200     |
| GET    | `/api/admin/statistics/reports/club/:id?month` | administrator | 200     |
| GET    | `/api/admin/statistics/reports/demand?month`   | administrator | 200     |

Other status codes: `400` invalid event or month (`Use a month like 2026-11`, `This month has not
started yet`, a sport that doesn't exist), `401` no administrator token for the dashboard (another
role's token too, as everywhere under `/api/admin`) or a `childId` without a parent token for an
event, `404` an activity parents can't see, an unknown fund, someone else's child, or an unknown
club.

### Recording an event

The body is one event; `type` decides the other fields:

```json
{ "type": "VISIT" }
{ "type": "SEARCH", "sportId": 3, "age": 8, "resultCount": 0 }
{ "type": "SEARCH", "childId": 12, "resultCount": 4 }
{ "type": "LISTING_IMPRESSION", "activityIds": [4, 9, 15] }
{ "type": "DETAIL_VIEW", "activityId": 4, "fromResults": true }
{ "type": "FUNDING_INFO_VIEW" }
{ "type": "FUND_LINK_CLICK", "fundId": 2 }
```

- A search needs a sport, an age or a child, and not both an age and a child. A `childId` needs
  the parent's token and gives `404` for someone else's child; the server stores the child's age,
  not the child.
- Impressions take 1-50 ids; duplicates and activities parents can't see are skipped (no error,
  the list was what the parent saw a moment ago).
- `QUESTIONNAIRE_COMPLETED` is not sent by the frontend: `POST /api/eligibility-questionnaire`
  records it after a valid answer.

Response: `201` with `{ "recorded": 3 }` (the number of rows stored; 0 for a robot or a non-parent
account).

### The dashboard responses

Every response with a period starts with the same fields (`StatisticsMeta`):

```json
{
  "period": {
    "month": "2026-12",
    "from": "2026-11-30T23:00:00.000Z",
    "to": "2026-12-15T12:00:00.000Z",
    "complete": false,
    "previous": { "from": "2026-10-31T23:00:00.000Z", "to": "2026-11-15T12:00:00.000Z" }
  },
  "collectedSince": "2026-09-23T08:12:00.000Z",
  "collection": "FULL",
  "generatedAt": "2026-12-15T12:00:00.000Z"
}
```

A count is `{ "value": 4812, "previous": 4077 }`; a week is
`{ "weekStart": "2026-12-07", "value": 412, "partial": false }`. The exact shapes are the types in
`src/types/statistics.types.ts`; the Frontend mirrors them in `src/features/statistics/api.ts`.

- **overview**: visits (R1) with `weeklyVisits`, `newParentAccounts` and `parentAccounts`
  (R3), `interests` (C2), `fundLinkClicks` (F4), `offerToday`, and `attention`
  (searches without results, activities waiting for review).
- **demand**: `searches`, `searchesWithoutResults`, `searchesWithFewResults` (1-2), `sports` and
  `ageGroups` (D1, D2), and `topSearchesWithoutResults`: the 10 most frequent sport and age group
  combinations that found nothing, each with how many matching activities are live today.
- **clubs**: `totals` (K1, K2, C1, C2, and `detailsToInterestRate`: interests per opened page)
  and a row per club, most shown first.
- **clubs/:id**: the same for one club, plus interests per status (as
  the club set it), detail views per week and a row per activity.
- **funding**: `infoViews` (F1), `fundLinkClicks` (F4) per week and per fund,
  `questionnaireCompletions` (F3).
- **offer**: clubs, live activities per sport, and the 10 oldest versions waiting for review.
- **reports/club/:id** and **reports/demand**: the same numbers as `{ value, hidden }` (see
  "Privacy first"); the demand report keeps the platform totals and only lists top rows with at
  least 5 searches. The club report also has a row per activity; when a club total is hidden,
  1 to 4 is hidden per row, as everywhere; when the club total is shown, `hideSmallParts()` also
  hides a second row if only one was hidden, so a hidden row can't be worked out from the total.

**Placeholder:** the age groups are 0-3, 4-6, 7-9, 10-12 and 13+ (`AGE_GROUPS` in
`statistics.service.ts`); the upper group still has to be agreed with the stakeholder.

## Demo data

`npm run statistics:demo` fills an empty `statistic_events` table with 12 weeks of **simulated**
events based on the live activities, sports and funds, so the dashboard has something to show
locally. `npm run statistics:demo -- --remove` deletes all events again. It refuses to run in
production. The pages don't mark demo numbers, so only run it on a local or test database.

## Files

`src/{routes,controllers,validators,types,repositories}/statistics.*.ts`;
`statistics.service.ts` (the dashboard), `statisticEvents.service.ts` (recording) and
`statisticsPeriods.service.ts` (Amsterdam months and weeks). The events route is mounted at
`/api/statistics`, the dashboard inside `admin.routes.ts` behind `requireAdministrator`.
Tests: `tests/statisticEvents.test.ts`, `tests/statistics.test.ts` (with a fixed clock) and
`tests/statistics.service.test.ts` (periods and hiding small numbers). Postman:
`postman/local-heroes-statistics.postman_collection.json`.

## Not built yet

- **Rate limiting** on `POST /api/statistics/events`: anyone can send events, so a script could
  inflate the numbers. Needed before the numbers are used outside the team.
- **Retention**: how long raw events are kept, and aggregating them into daily totals.
- **Offer snapshots**, so S1-S3 can be shown per month.
- **Trial bookings and membership** (C3-C5, L4, L5): there is no booking flow yet. The dashboard
  says "nog niet gemeten".
- **Informing visitors**: the privacy statement should say that anonymous usage is counted. A
  privacy adviser should review this feature before it goes live.
