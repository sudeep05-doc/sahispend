# Kharcha

An expense tracker you can rely on: exact to the paisa, usable with no connection, and careful with your data. *Kharcha* is Hindi for "expense".

It rebuilds [Expense-Tracker-MERN](https://github.com/sudeep05-doc/Expense-Tracker-MERN). Stage 1 was the exact, offline base. Stage 2 adds quick ways to put expenses in.

## Ways to add an expense

| You give it | Example |
|---|---|
| A sentence, in English, Hindi or Hinglish | `chai 40, auto 120 yesterday` · `दूध के ₹60 दिए` |
| Bank and UPI messages | Paste one or many. OTPs, refunds, reminders and money received are left out, with the reason |
| Receipt photos and payment screenshots | Choose several at once. The part of the photo with the total is shown beside the amount |
| Bank and card statements | PDF (with its password), CSV, XLSX, and the web pages some banks save as .xls |
| Something shared from another app | On Android, once Kharcha is installed |

To speak instead of typing, use the microphone on your phone's keyboard.

**Nothing is saved until you press Add.** Everything found goes to a check screen first, where doubtful amounts say why they are doubtful.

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
| `npm test` | Money, reading, accounts, sync and import, against a real throwaway MongoDB |
| `npm run test:browser` | Adding by text, photo and file, offline use, conflicts, accessibility and speed in real Chrome |
| `npm run check` | Type check |

## How it works

**Money** is whole paise everywhere. Text becomes paise once (`shared/money.ts`) and unclear input is refused, never guessed.

**Offline first.** Every change is saved on the device at once, with a queue of changes to send (`client/src/store.ts`). A service worker keeps the app itself on the device.

**Sync** (`server/sync.ts`) runs each batch in one database transaction that also raises the account's change counter, so no device can skip a change that is still being saved. Repeated deliveries are recognised and applied once. If two devices change the same item, neither version is thrown away: the person picks.

**Reading** (`shared/capture`, `client/src/read.ts`) happens on the device. No photo, message, statement or statement password is sent anywhere; only the expenses you add are synced. It uses written rules, plus [Tesseract](https://github.com/naptha/tesseract.js) for photos, so there is no AI service, key or bill.
- Statements are checked row by row against their own running balance. Rows that don't add up are marked.
- Receipts are added up: if the items don't make the total, it asks. Shadows are evened out and the receipt is read again.
- Tesseract doesn't know the ₹ sign and reads it as a 3 or 2, which would turn ₹89 into 389. `client/src/rupee.ts` compares the first character's shape with ₹ and every digit to catch this.
- The same payment isn't added twice: bank references are remembered, and similar expenses are pointed out.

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

## How well it reads

| Input | Result | Measured on |
|---|---|---|
| Bank messages | 88 of 92 sorted correctly into spending or not, on the first try | Anonymised messages from 12 banks not used while building. 91 of 92 after fixes |
| Statements | All 431 payments right | 10 generated files in the style of Indian banks |
| Receipts and payment screens | 56 of 56 totals and dates right, 19 of them with a question | Generated images with blur, tilt, shadow and JPEG noise, not used while building |

Generated files are easier than real ones. Expect lower scores on crumpled, faded or handwritten bills.

## Known limits

- Photos: English print only. The reader (about 7 MB) downloads the first time you use it, then works offline. The same goes for the PDF reader.
- Older binary .xls files and scanned PDFs can't be read. Choose CSV, XLSX or the bank's own PDF.
- A web app can't read SMS by itself. Paste messages, or share them from another app on Android.
- Amounts must be in figures: "chai 40", not "chai forty".
- Rupees only, one person per account, and expenses only (no income).
- Data on the device is not encrypted by the app. It relies on the device's own lock.
- If you lose both the password and the recovery code, the account can't be recovered.
- Sign-in attempt counts are kept in memory, so they reset when the server restarts.
