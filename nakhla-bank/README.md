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

## Languages and where they are

| Language | Folder | What it does |
| --- | --- | --- |
| TypeScript | `web/` | Web interface and business rules. `npm run build` writes `../public/nakhla-bank/` |
| HTML | `../public/nakhla-bank/` | Entry page and help pages in three languages |
| JavaScript | `server/` | Node server |
| Dart | `mobile/` | Flutter app: sign in and see accounts |
| PLpgSQL | `db/` | PostgreSQL ledger: transfers, limits, tamper-evident audit log |
| Python | `tools/risk_report/` | Flags unusual debits in a CSV statement |
| Rust | `tools/statement_check/` | Checks that a CSV statement adds up |

The PostgreSQL ledger is tested on its own. The server still stores its data in SQLite.

## Run the other parts

```sh
npm run build                                   # needs TypeScript (tsc)
./db/test.sh                                    # needs PostgreSQL
python3 tools/risk_report/report.py statement.csv
cargo run --manifest-path tools/statement_check/Cargo.toml -- statement.csv
```

Mobile app (needs Flutter), with the server already running:

```sh
cd mobile
flutter create --platforms=android .   # creates the Android folder once
adb reverse tcp:3000 tcp:3000          # lets the phone reach localhost:3000
flutter run
```

A release build also needs the `INTERNET` permission in `android/app/src/main/AndroidManifest.xml`.

## Two versions, one interface

| | Demo (GitHub Pages) | Server |
| --- | --- | --- |
| Where data lives | The browser tab | SQLite on the server |
| Real security controls | No, it only shows the screens | Yes |

The interface is written in `web/` and built into `../public/nakhla-bank/`. The server is in `server/`.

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
