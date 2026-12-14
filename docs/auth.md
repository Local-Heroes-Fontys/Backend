# Accounts, login and who may do what

There are three kinds of accounts, each in its own table. They share **one login**: an email
belongs to one account only, so the email says which account logs in.

| Role                  | Table                  | How the account is made                                                     |
| --------------------- | ---------------------- | --------------------------------------------------------------------------- |
| `parent`              | `parents`              | The parent signs up: `POST /api/auth/parents/signup`                        |
| `club_representative` | `club_representatives` | An administrator creates it with the club (`POST /api/admin/clubs`) or adds |
|                       |                        | it to a club (`POST /api/admin/clubs/:id/representatives`)                  |
| `administrator`       | `administrators`       | `npm run admin:create` on the server; there is no sign-up                   |

Browsing sports, clubs, activities and funds needs no account.

## Endpoints

| Method | URL                        | Who           | Success |
| ------ | -------------------------- | ------------- | ------- |
| POST   | `/api/auth/parents/signup` | everyone      | 201     |
| POST   | `/api/auth/login`          | everyone      | 200     |
| GET    | `/api/auth/me`             | any logged-in | 200     |
| PUT    | `/api/auth/password`       | any logged-in | 204     |

Other status codes: `400` invalid input or wrong current password, `401` wrong email or password,
or no/invalid token, `403` account blocked, `409` the email already has an account (of any role).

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
- **One login for every role.** The user doesn't choose a role: the response's `account.role` says
  which account logged in, and the frontend opens that role's pages. The old URLs per role
  (`/api/auth/parents/login` and so on) are gone.

### One email, one account

An email can belong to only one account, whatever the role: a parent can't sign up with a club
representative's email, and an administrator can't create a representative with a parent's email
(both `409 An account with this email already exists`). That is what makes one login possible.

- The table `account_emails` has every account's email as its **primary key**, with a link to the
  one account it belongs to. Every account is created together with its row, in one write
  (`registerEmail()` in `accounts.repository.ts`), so the database refuses a duplicate, also for
  two requests at the same moment. The services check first (`isEmailInUse()`) for a clear 409.
- Deleting an account deletes its row (`ON DELETE CASCADE`), so the email is free again.
- MySQL allows no CHECK constraint on columns with a cascading foreign key, so "each row points to
  exactly one account" is kept by the repositories: only `registerEmail()` writes the table.
- The migration `*_unique_account_emails` registers the existing accounts. If an email was already
  used twice, it stops with `Duplicate entry '<email>'`: give one account another email, then run
  `npm run db:deploy` again.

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

`npm run db:seed` adds demo representatives (`vertegenwoordiger@demo-club.nl`,
`vertegenwoordiger@demo-zwemclub.nl`, `vertegenwoordiger@demo-judoschool.nl`,
`vertegenwoordiger@demo-tennisclub.nl`, `vertegenwoordiger@demo-basketbal.nl`) and a demo
administrator (`beheerder@localheroes.nl`), all with password `demo-wachtwoord`. Log in with the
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
