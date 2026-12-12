# Nakhla Bank

An online banking platform in French, Arabic and English. **Nakhla Bank is fictional.** It is a portfolio and proposal project, not affiliated with BDL or any other bank, and it must not be used to collect real customer data.

Live demo: https://daiwassim.github.io/nakhla-bank/

## What it does

- Sign in with a password and a one-time code (works with Google Authenticator)
- Current, savings and foreign currency accounts, with RIB copy
- Operation history, search and CSV statement
- Transfers between own accounts or to another RIB, with a daily limit
- Card lock, unlock and permanent block
- Loan and Murabaha estimate (example rates)
- Signed-in devices, activity log, password change, automatic sign-out

## Two versions, one interface

| | Demo (GitHub Pages) | Server |
| --- | --- | --- |
| Where data lives | The browser tab | SQLite on the server |
| Real security controls | No, it only shows the screens | Yes |

The interface is in `../public/nakhla-bank/`. The server is in `server/`.

## Run the server

Needs Node 22.13 or newer. There are no packages to install.

```sh
cd nakhla-bank
npm run seed    # creates client.test and prints its password and authenticator key once
npm start       # http://localhost:3000
npm test
```

## Security measures (server)

- Passwords hashed with scrypt, authenticator keys encrypted with AES-256-GCM
- One-time codes accepted once, with a limit on guesses
- A new code for paying someone else, unlocking or blocking the card, and changing the password
- Sign-in attempts limited per account and per address
- HttpOnly, SameSite=Strict session cookie, CSRF token and Origin check
- Sign-out after 5 idle minutes, 30 minutes at most
- Money stored in centimes, transfers atomic and safe to retry
- Strict Content Security Policy, no third-party scripts or fonts

## Before any real use

This is not ready to hold real money. A bank would still need at least: an independent penetration test, HTTPS with a managed secrets store, device enrolment and account recovery, fraud monitoring, backups, a real core banking connection, and regulatory approval.

To deploy the server, set `NODE_ENV=production`, `NAKHLA_KEY` (64 hex characters), `PUBLIC_ORIGIN` (your https address), and `TRUST_PROXY=1` behind a reverse proxy.

Fonts: IBM Plex Sans and Reem Kufi, SIL Open Font License.
