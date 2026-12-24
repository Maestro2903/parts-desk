# Development

The [README](../README.md#getting-started) has the steps to start it. The backend creates its tables and an invented catalogue
the first time it runs, plus 84 past orders so the overview isn't empty. Set `SAMPLE_HISTORY=false` before that first run to
leave the orders out.

To start again from nothing, `docker compose down -v` deletes the local database.

## Settings

Copy `.env.example` to `.env`. Only the first two are needed.

| Setting | For |
|---|---|
| `DATABASE_URL` | PostgreSQL with pgvector. The example value fits `docker compose` |
| `STAFF_API_TOKEN` | The owner's password. It keeps working after the owner picks another, so treat it as a master key |
| `ANTHROPIC_API_KEY` | Reading messages and photos with Claude |
| `ELEVENLABS_API_KEY` | Voice notes |
| `PROXY_SECRET` | Shared by the site and the backend, so nothing else can call the backend |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SID` | Texts customers their sign-in code. Without them it is shown on the screen |
| `SHOW_CODES` | `false` stops codes being shown, so nobody can sign in until Twilio is set up |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Online payments. Keys starting `rzp_test_` move no real money |
| `WHATSAPP_*` | Meta's four values, or 360dialog's test key |
| `CF_ACCOUNT_ID`, `CF_AI_TOKEN` | Search by meaning |
| `CHAT_URL`, `STAFF_URL` | The customer and staff addresses, used in bill links and alerts. Set both when hosting |

`api/app/config.py` has the rest, such as daily limits. The website reads `API_URL`, `PROXY_SECRET` and
`NEXT_PUBLIC_CHAT_URL`, and the defaults work locally.

## Where things are

```
api/app/
  main.py        every route, and who may call it
  service.py     receives messages, processes them, sends replies
  graph.py       the steps for one message
  prompts/       what the AI is told, and what it must not do
  login.py       signing in to the chat with a code
  extract.py     Claude, and a simpler reader used without a key
  matching.py    finds the part and scores it
  orders.py      prices, stock, totals, approval
  offers.py      what to offer when stock is short
  till.py        payments, handing over, cancelling, refunds
  pay.py         Razorpay
  billing.py     GST, bill numbers, bills          pdf.py draws them
  ship.py        parcels, labels, e-way files      transit.py has the rules
  hsn.py         HSN codes and usual GST rates
  replies.py     every sentence a customer can read, in three languages
  migrations/    numbered SQL files
web/src/
  proxy.ts       which address shows what
  app/           pages
  components/    shop/ is the staff side, chat/ the customer side, ui/ comes from shadcn/ui
  lib/api.ts     every call to the backend, with its types
evals/           test messages and scripts that score them
keepalive/       the Cloudflare Worker
```

## Tests

```sh
cd api
uv run ruff check .
uv run pytest                          # needs the database running
uv run python -m tests.postman.run     # needs the Postman CLI

cd ../web
pnpm check                             # types
pnpm build
pnpm e2e                               # browser tests, needs the database too
```

The tests make their own database and delete it afterwards, so your local data is safe. They never call Claude, Razorpay or Twilio,
even with keys in `.env`.

The Postman run sends 163 requests that follow orders from the first message to the refund, and tries forged payments, wrong codes, wrong
passwords and short stock. Install the tool with `npm install -g postman-cli`. It starts its own server with a pretend
Razorpay and uploads nothing.

The browser tests in `web/e2e` build the site, start it with a clean shop on ports 8090 and 4390, and use it like a customer and like
staff. Get the browser once with `pnpm exec playwright install chromium --only-shell`. They measure that nothing overlaps from
320 to 2560 px, that the bars of the orders page line up, and that movement stops when someone asks for less. They can't tell
whether a page looks good, so click through a changed page yourself too, on a phone width and in dark mode.

GitHub runs the same checks on every pull request.

## Common changes

**Change what customers read.** Edit `replies.py`, in English, Tamil and Hindi. Don't send customers text from a model.

**Change the database.** Add the next numbered file to `migrations`. It runs once, when the server starts. Never edit a file that
has already run on the live database.

**Change a staff page.** Keep the bars at the top and bottom 56 px high (`h-14`). Tabs over a line use the `tab-box` style with a
`Glide` in the same group. Never give two neighbours in JSX the same `key`, or React leaves the old one on the page.

**Add a shortcut.** Put the key in `OrdersPage.tsx` and show it in a tip with `Shortcut`, which writes ⌘ on a Mac and
Ctrl elsewhere. Keep it off the button itself.

**Change how a bill looks.** Change `BillPaper.tsx` and `pdf.py` together, and look at a bill with GST, one without, and a credit
note. Don't change what `billing.py` saves without checking that older bills still open.

**Add a staff route.** Give it the narrowest role in its signature (`Sell`, `Stock`, `Parts` and so on in `main.py`), add its call to
`web/src/lib/api.ts`, and test that a role without access gets a 403.

**Change how messages are read or matched.** Score it before and after with `uv run python ../evals/orders.py` in `api/`. That
calls Claude and costs a few cents.

**Change what the AI is told.** Edit the files in `api/app/prompts`, then run `evals/orders.py` three times: on its own, with
`--heldout` and with `--safety`. Compare with [the results](results.md) before keeping the change.

**Use another SMS company.** Change `_twilio`, `send` and `check` in `login.py`. The limits around them stay the same.

**Use another payment company.** Write a class with the same methods as `Razorpay` in `pay.py`.

## Keys and private data

- Keys go in `.env`, which git ignores. Never put one in code, a test, a commit message or a screenshot.
- Use invented names, numbers such as 90000 00001 and invented shops in tests and pictures. No real customer's data goes in the repo.
- Before committing, look through `git diff --cached`. A key that was ever pushed has to be replaced, because deleting it leaves it in
  the history.
