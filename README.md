# SahiSpend

An expense tracker you can rely on: exact to the paisa, usable with no connection, and careful with your data. *Sahi* is Hindi for "right".

It rebuilds [Expense-Tracker-MERN](https://github.com/sudeep05-doc/Expense-Tracker-MERN). Stage 1 was the exact, offline base. Stage 2 added quick ways to put expenses in. Stage 3 learns from them: categories, bills, forecasts and answers to questions. Accounts then show what's left in the bank, in cash and on cards.

**Try it without an account:** the welcome page opens the real app with made-up data. That data stays in the browser, the server is never contacted, and closing the sample deletes it.

## Ways to add an expense

| You give it | Example |
|---|---|
| A sentence, in English, Hindi or Hinglish | `chai 40, auto 120 yesterday` · `दूध के ₹60 दिए` |
| Bank and UPI messages | Paste one or many. OTPs and reminders are left out, with the reason. So are refunds and money received, unless you track accounts |
| Receipt photos and payment screenshots | Choose several at once. The part of the photo with the total is shown beside the amount |
| Bank and card statements | PDF (with its password), CSV, XLSX, and the web pages some banks save as .xls |
| Something shared from another app | On Android, once SahiSpend is installed |

To speak instead of typing, use the microphone on your phone's keyboard.

**Nothing is saved until you press Add.** Everything found goes to a check screen first, where doubtful amounts say why they are doubtful.

## What it tells you

| | |
|---|---|
| **Answers** | "How much more did I spend on food than last month?" · "chai pe kitna kharch hua" · "पिछले महीने कितना खर्च हुआ" · then "and in October?" |
| **Bills** | Finds rent, recharges and subscriptions in your expenses and offers to add them. Shows what's due, notices price rises, and makes a calendar file so your phone can alert you |
| **Forecast** | Where the month is heading, as a likely range, and which budgets it will pass |
| **Safe to spend** | What's left for each day, after keeping money aside for bills still due |
| **Accounts** | What each bank account, wallet, purse and credit card holds or owes now, and what's left after paying the cards |
| **Categories** | Follow your own corrections. One correction can move every expense with that name |

## Accounts

Enter once what each place holds. After that:
- **Spending** comes off the account it was paid from. UPI and debit cards belong to their bank account; a credit card shows what you owe.
- **Moving money** (a cash withdrawal, a card bill, a transfer) changes two balances and is never counted as spending. Salary and refunds are "money in"; savings and loans are "money out".
- **Which account?** The app uses your habit for that name or way of paying, or the only one it could be. Otherwise it asks. Bank messages are matched by the last digits you give an account.
- **If a balance drifts,** Correct balance compares it with the real figure and offers to record the difference.

Accounts are optional. Without them, nothing else changes. SahiSpend never connects to a bank.

## Run it

You need Node 22.18 or newer, and MongoDB installed (`brew install mongodb-community`). No accounts or keys.

```bash
npm install
npm run start:local
```

Open http://localhost:8788 and press **Try it with sample data**. To have the same data in a real account on this computer, run `npm run sample` in a second terminal; the sign-in is at the top of `scripts/sample.ts`.

| Command | What it does |
|---|---|
| `npm run dev` | Development, with live reload on port 5178 |
| `npm test` | Money, reading, insights, accounts, sync and import, against a real throwaway MongoDB |
| `npm run test:browser` | The welcome page and sample, adding by text, photo and file, questions, bills, accounts, offline use, conflicts, accessibility and speed in real Chrome |
| `npm run check` | Type check |
| `npm run shots` | Retakes the welcome page's pictures from the running app. Run it after changing how a screen looks, then build again |

## How it works

**Money** is whole paise everywhere. Text becomes paise once (`shared/money.ts`) and unclear input is refused, never guessed.

**Offline first.** Every change is saved on the device at once, with a queue of changes to send (`client/src/store.ts`). A service worker keeps the app itself on the device.

**Sync** (`server/sync.ts`) runs each batch in one database transaction that also raises the account's change counter, so no device can skip a change that is still being saved. Repeated deliveries are recognised and applied once. If two devices change the same item, neither version is thrown away: the person picks.

**Reading** (`shared/capture`, `client/src/read.ts`) happens on the device. No photo, message, statement or statement password is sent anywhere; only the expenses you add are synced. It uses written rules, plus [Tesseract](https://github.com/naptha/tesseract.js) for photos, so there is no AI service, key or bill.
- Statements are checked row by row against their own running balance. Rows that don't add up are marked.
- Receipts are added up: if the items don't make the total, it asks. Shadows are evened out and the receipt is read again.
- Tesseract doesn't know the ₹ sign and reads it as a 3 or 2, which would turn ₹89 into 389. `client/src/rupee.ts` compares the first character's shape with ₹ and every digit to catch this.
- The same payment isn't added twice: bank references are remembered, and similar expenses are pointed out.

**Learning** (`shared/insight/learn.ts`) uses only your own expenses. The latest correction for a name wins; a very different amount counts as a different kind of payment; new names are judged by their words, typing slips included. If two categories are about as likely, it offers both and picks neither.

**Bills** (`shared/insight/bills.ts`) are found by their rhythm: weekly to yearly, including the 28, 56 and 84 days of phone packs. A finding is only a suggestion until you add it, and a refusal is remembered. A bill counts as paid when you record an expense that matches it.

**Balances** (`shared/accounts.ts`) are never stored. Each is the amount you entered plus everything recorded since, so an edit, an undo or a change from another device can't leave one wrong. Anything dated before the amount you entered is already part of it and isn't counted again.

**The forecast** (`shared/insight/forecast.ts`) is what's spent, plus bills still due, plus ordinary days at your own pace. It waits for four weeks of history.

**Questions** (`shared/insight/ask.ts`) are turned into a filter and a sum by written rules, not by a language model. Ordinary arithmetic then gives the answer, so a figure is never made up. Each answer shows what it was based on, names any word it didn't understand, and compares part of this month with the same days of the last. Questions are never sent anywhere.

**Look.** Marigold fills, ink blue writes, and every category has its own colour and drawing (`client/src/category.tsx`), always next to its name. Amounts count up and rings fill briefly; with "reduce motion" on, they simply appear.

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

## How well it works

| Input | Result | Measured on |
|---|---|---|
| Bank messages | 88 of 92 sorted correctly into spending or not, on the first try | Anonymised messages from 12 banks not used while building. 91 of 92 after fixes |
| Money in, and which account | 70 of 88 credits recognised on the first try, all 88 after fixes. Account digits right in 129 of 130, then 146 of 146 | The same kind of messages, also used for the fixes. No payment was mistaken for money in |
| Statements | All 431 payments right | 10 generated files in the style of Indian banks |
| Receipts and payment screens | 56 of 56 totals and dates right, 19 of them with a question | Generated images with blur, tilt, shadow and JPEG noise, not used while building |
| Questions | 55 of 60 answered correctly on the first try. In the other 5 the answer showed it had counted something else | Questions in English, Hinglish and Hindi, written before running them. All 206 in `tests/questions.ts` are right after fixes |
| Categories | 94 right, 11 wrong and 41 left for you to choose, against 70, 22 and 54 for stage 2 | 146 expenses of 3 made-up people, also used while building |
| Finding bills | 3,624 of 3,779 found, with 3 false alarms | 800 simulated people |
| Forecast | The month's total landed in the likely range 82% of the time. The middle figure was typically 8% out, against 23% for "spent so far, scaled up" | The same 800 people |

Generated files and simulated people are easier than real ones. Expect lower scores on crumpled, faded or handwritten bills, and on irregular spending. The questions were written by the same author as the rules, so other people's wording will be missed more often.

## Known limits

- Photos: English print only. The reader (about 7 MB) downloads the first time you use it, then works offline. The same goes for the PDF reader.
- Older binary .xls files and scanned PDFs can't be read. Choose CSV, XLSX or the bank's own PDF.
- A web app can't read SMS by itself. Paste messages, or share them from another app on Android.
- Amounts must be in figures: "chai 40", not "chai forty".
- Questions it can answer are about what you've recorded: totals, counts, averages, comparisons, largest and latest, budgets, bills, balances and this month's forecast. It isn't a chatbot and gives no advice.
- It can't alert you while it's closed. Bills show when you open it, and the calendar file covers the rest. If a bill changes, add the file again.
- Balances are only as complete as what you record. The app can't see your bank, so correct them now and then.
- Money in raises a balance, but there are no income reports. Rupees only, and one person per sign-in.
- Data on the device is not encrypted by the app. It relies on the device's own lock.
- If you lose both the password and the recovery code, the account can't be recovered.
- Sign-in attempt counts are kept in memory, so they reset when the server restarts.
