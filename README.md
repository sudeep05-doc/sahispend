# Kharcha

An expense tracker you can rely on: exact to the paisa, usable with no connection, and careful with your data. *Kharcha* is Hindi for "expense".

This is stage 1 of rebuilding [Expense-Tracker-MERN](https://github.com/sudeep05-doc/Expense-Tracker-MERN). It has no AI yet.

## Run it

You need Node 22.18 or newer, and MongoDB installed (`brew install mongodb-community`). No accounts or keys.

```bash
npm install
npm run start:local
```

Open http://localhost:8788. For made-up data to explore, run `npm run sample` in a second terminal; the sign-in is at the top of `scripts/sample.ts`.

| Command | What it does |
|---|---|
| `npm run dev` | Development, with live reload on port 5178 |
| `npm test` | Money, accounts, sync and import, against a real throwaway MongoDB |
| `npm run test:browser` | Offline use, conflicts, accessibility and speed in real Chrome |
| `npm run check` | Type check |

## How it works

**Money** is whole paise everywhere. Text becomes paise once (`shared/money.ts`) and unclear input is refused, never guessed.

**Offline first.** Every change is saved on the device at once, with a queue of changes to send (`client/src/store.ts`). A service worker keeps the app itself on the device.

**Sync** (`server/sync.ts`) runs each batch in one database transaction that also raises the account's change counter, so no device can skip a change that is still being saved. Repeated deliveries are recognised and applied once. If two devices change the same item, neither version is thrown away: the person picks.

**Budgets** apply from one month until a later one replaces them, so changing today's budget never rewrites the past.

**Sign-in**
- Passwords are stored with scrypt. Sessions are random tokens in HttpOnly, SameSite=Strict cookies, and the database holds only their fingerprints.
- Guessing is limited per account and per address.
- Forgotten passwords use a one-time recovery code, so no email service is needed.
- A session ended from another device hides the data on that device but keeps its unsent changes.

## Put it online for free

One Render service serves both the app and its API, because secure cookies need them on the same address.

1. In MongoDB Atlas, create a free cluster or use your existing one. `DB_NAME` keeps this app's data apart from the old app's.
2. In Render, choose **New**, then **Blueprint**, and pick this repository.
3. Paste your Atlas connection string as `MONGODB_URI`.
4. After creating your own account, set `SIGNUPS` to `0` if it is only for you.

Free plans have limits: Render sleeps after 15 quiet minutes, so the first sync can take about a minute (the app opens at once regardless). Atlas pauses a free cluster after 30 days without use, and you resume it from its website.

## Moving your old data

1. Copy `.env.example` to `.env` and fill in `OLD_MONGODB_URI` and `MONGODB_URI`.
2. Run `npm run import`. This is a dry run: it lists what would be copied and anything it would leave out, with the reason.
3. Run `npm run import -- --write` to copy.

The old database is only read. Old passwords keep working, and get stronger storage at the first sign-in. The old app didn't record how something was paid, so imported expenses say "Other".

## Known limits

- Rupees only, one person per account, and expenses only (no income).
- Data on the device is not encrypted by the app. It relies on the device's own lock.
- If you lose both the password and the recovery code, the account can't be recovered.
- Sign-in attempt counts are kept in memory, so they reset when the server restarts.
