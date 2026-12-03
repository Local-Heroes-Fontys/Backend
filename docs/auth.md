# Accounts, login and who may do what

There are three kinds of accounts, each in its own table and with its own login URL:

| Role                  | Table                  | How the account is made                                                     |
| --------------------- | ---------------------- | --------------------------------------------------------------------------- |
| `parent`              | `parents`              | The parent signs up: `POST /api/auth/parents/signup`                        |
| `club_representative` | `club_representatives` | An administrator creates it with the club (`POST /api/admin/clubs`) or adds |
|                       |                        | it to a club (`POST /api/admin/clubs/:id/representatives`)                  |
| `administrator`       | `administrators`       | `npm run admin:create` on the server; there is no sign-up                   |

Browsing sports, clubs, activities and funds needs no account.

## Endpoints

| Method | URL                                    | Who           | Success |
| ------ | -------------------------------------- | ------------- | ------- |
| POST   | `/api/auth/parents/signup`             | everyone      | 201     |
| POST   | `/api/auth/parents/login`              | everyone      | 200     |
| POST   | `/api/auth/club-representatives/login` | everyone      | 200     |
| POST   | `/api/auth/administrators/login`       | everyone      | 200     |
| GET    | `/api/auth/me`                         | any logged-in | 200     |
| PUT    | `/api/auth/password`                   | any logged-in | 204     |

Other status codes: `400` invalid input or wrong current password, `401` wrong email or password,
or no/invalid token, `403` account blocked, `409` email already has a parent account.

### Sign-up and login

Body: `{ "email": "ouder@example.com", "password": "een-goed-wachtwoord" }`. At sign-up a parent
may also send `name` and `phone` (optional contact details for clubs, see
[parents-and-children.md](parents-and-children.md#profile-contact-details)). Emails are trimmed and
lowercased. A new password follows `passwordSchema` (8 to 128 characters, not only spaces); at
login only the length is checked, so older accounts keep working.

Response (`201` for sign-up, `200` for login):

```json
{
  "token": "eyJhbGciOiJIUzI1NiIs...",
  "account": {
    "role": "parent",
    "id": 1,
    "email": "ouder@example.com",
    "name": null,
    "phone": null
  }
}
```

Send the token on every request as `Authorization: Bearer <token>`. It is valid for 8 hours.
`account` depends on the role:

```json
{ "role": "club_representative", "id": 4, "name": "Jan de Vries", "email": "jan@club.nl", "clubId": 2, "mustChangePassword": true }
{ "role": "administrator", "id": 1, "name": "Demo Beheerder", "email": "beheerder@localheroes.nl" }
```

- A wrong password and an unknown email give the **same** `401 Invalid email or password`, and take
  about as long (an unknown email is still checked against a dummy hash), so the login can't be used
  to find out who has an account.
- A **blocked** account (a parent, or a representative of a blocked club) gets
  `403 This account is blocked...`, but only after the right password, so a stranger still learns
  nothing. Tokens issued before the block stop working at once. See
  [admin.md](admin.md#blocking).
- Each role has its own login URL. A representative's email and password don't work on the parent
  or administrator login, even if the same email exists in two tables.

`GET /api/auth/me` returns the `account` part for the token, so the frontend knows who is logged in.

### Temporary passwords

An administrator chooses a temporary password for every new representative and passes it on (by
phone or in person; the API sends no email). The account has `mustChangePassword: true`:

1. The representative logs in normally and sees `mustChangePassword: true`.
2. Every representative endpoint answers `403 Change your temporary password first`.
3. `PUT /api/auth/password` with the temporary password as `currentPassword` sets their own
   password and `mustChangePassword` becomes `false`. The same token then works everywhere.

### PUT /api/auth/password

```json
{ "currentPassword": "tijdelijk-wachtwoord", "newPassword": "mijn-eigen-wachtwoord" }
```

The current password is asked again, so someone at an unlocked computer can't take over the account.
The new password follows `passwordSchema` and must differ from the current one. Response `204`.

## Who may do what

The token says only the role and the account id. Everything else is read from the database on
every request (`requireParent`, `requireClubRepresentative`, `requireAdministrator`,
`requireAccount` in `src/middleware/`), so a deleted or blocked account's token stops working immediately and
a representative's club can't be faked.

| Area                                        | Who                                                                |
| ------------------------------------------- | ------------------------------------------------------------------ |
| `GET` sports, clubs, funds                  | everyone (only approved, unblocked clubs)                          |
| `GET /api/activities`                       | everyone; visitors get a preview (2 items), accounts the full list |
| `GET /api/activities/:id`                   | any logged-in account (visitors are asked to sign up)              |
| `/api/me/profile`, `/api/eligibility-...`   | parent                                                             |
| `/api/auth/...` sign-up and login           | everyone                                                           |
| `/api/me/children/...`, `/api/me/interests` | parent: only their **own** children, saved activities, interests   |
| `/api/me/club/...`                          | representative: only their **own** club, its activities, interests |
| `POST/PUT/DELETE /api/activities`           | representative: create for the own club; change/delete only own    |
| `/api/admin/...`                            | administrator                                                      |

**Ownership.** Under `/api/me` the owner always comes from the token, never from the URL, so another
family's or club's data can't even be addressed. Where an id is in the URL (a child, an interest, an
activity), the owner is part of the query's `where`, so the check and the write are one operation.

**404 or 403.** Private data (a child, an interest) of someone else is a `404`, so the API never
confirms that it exists. Public data (an activity of another club) is a `403`.

**A token of the wrong role is a `401`**, also when the id happens to exist in the other table: a
representative can never act as an administrator.

## Trying it locally

`npm run db:seed` adds a demo representative (`vertegenwoordiger@demo-club.nl`) and a demo
administrator (`beheerder@localheroes.nl`), both with password `demo-wachtwoord`. Log in with the
endpoints above, or print a token without the password (development only):

```bash
TOKEN=$(npm run -s token:dev -- vertegenwoordiger@demo-club.nl)
```

## Not built yet

- **Rate limiting on the login endpoints.** Nothing stops someone from trying many passwords.
  Add `express-rate-limit` (or limit in the reverse proxy) before going live.
- **Logging out / revoking tokens.** A token stays valid for 8 hours, also after a password change.
  If that is needed, store a `passwordChangedAt` and refuse tokens issued before it.
- **Forgotten password** (needs email sending).
- **Changing the email address, deleting an account** through the API.
