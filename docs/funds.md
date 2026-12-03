# Funds: financial help

When the costs of sport are a barrier, a family can get help from a fund. This feature lists those
funds so the frontend can show them ("Hulp vinden"). Administrators manage the list; everyone can
read it, without an account.

## The data

`Fund` stands alone: it has no relation to clubs or activities.

| Column            | Notes                                                                            |
| ----------------- | -------------------------------------------------------------------------------- |
| `name`            | 3–150 characters, unique. Dutch, shown as-is.                                    |
| `description`     | 10–5000 characters. Dutch: who it is for and what it pays for.                   |
| `applicant`       | `CONTACT_PERSON` (a teacher or social worker applies) or `PARENT_DIGID` (DigiD). |
| `applicationLink` | Where to apply. Must be an `http(s)://` address, at most 255 characters.         |

CHECK constraints in `*_add_interests_and_funds` refuse a blank name or description and a link that
doesn't start with `http://` or `https://`, also for data that doesn't come through the API.

## Endpoints

| Method | URL                    | Who           | Success |
| ------ | ---------------------- | ------------- | ------- |
| GET    | `/api/funds`           | everyone      | 200     |
| GET    | `/api/funds/:id`       | everyone      | 200     |
| POST   | `/api/admin/funds`     | administrator | 201     |
| PUT    | `/api/admin/funds/:id` | administrator | 200     |
| DELETE | `/api/admin/funds/:id` | administrator | 204     |

Other status codes: `400` invalid input, `401` no administrator token, `404` fund not found, `409`
a fund with this name already exists.

`GET /api/funds` returns `{ "data": [...] }`, sorted by name. The list is short, so it is not
paginated. POST and PUT take the same body (PUT replaces the whole fund):

```json
{
  "name": "Sportfonds Voorbeeld",
  "description": "Betaalt de contributie voor kinderen uit gezinnen met een laag inkomen.",
  "applicant": "CONTACT_PERSON",
  "applicationLink": "https://example.org/aanvragen"
}
```

Response: the fund with its `id`.

## Files

`src/{routes,controllers,services,repositories,validators,types}/funds.*.ts` for the public part;
the admin handlers are in `admin.controller.ts` and `admin.routes.ts`, behind
`requireAdministrator`. Tests: `tests/funds.test.ts`.

## Not part of this feature yet

- **Conditions** (income limit, age, municipality) as separate fields, so the frontend could filter
  ("which funds fit us?"). For now they are in the description. The Jeugdfonds questionnaire
  (`/api/eligibility-questionnaire`, see
  [parents-and-children.md](parents-and-children.md#jeugdfonds-questionnaire)) checks the Jeugdfonds
  criteria in code and returns this fund list with the result.
- **Linking a fund to clubs or activities** (some funds only pay for certain clubs).
- **Real fund data.** The seed adds fictional example funds outside production; administrators
  enter the real ones.
