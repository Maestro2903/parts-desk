# Development

The [README](../README.md#run-it-on-your-computer) has the steps to start it. The backend creates its tables and a made-up catalogue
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
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Online payments. Keys starting `rzp_test_` move no real money |
| `WHATSAPP_*` | Meta's four values, or 360dialog's test key |
| `CF_ACCOUNT_ID`, `CF_AI_TOKEN` | Search by meaning |
| `CHAT_URL` | The customer address, used in payment links |

`api/app/config.py` has the rest, such as daily limits. The website reads `API_URL`, `PROXY_SECRET` and
`NEXT_PUBLIC_CHAT_URL`, and the defaults work locally.

## Where things are

```
api/app/
  main.py        every route, and who may call it
  service.py     receives messages, processes them, sends replies
  graph.py       the steps for one message
  extract.py     Claude, and the rule-based reader used without a key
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
  components/    shop/ is the staff side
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
```

The tests make their own database and delete it afterwards, so your local data is safe. They never call Claude or Razorpay.

The Postman run sends 158 requests that follow orders from the first message to the refund, and tries forged payments, wrong
passwords and short stock. Install the tool with `npm install -g postman-cli`. It starts its own server with a pretend
Razorpay and uploads nothing.

There are no browser tests in the repo yet, so click through a changed page yourself, on a phone width and in dark mode too.

GitHub runs the same checks on every pull request.

## Common changes

**Change what customers read.** Edit `replies.py`, in English, Tamil and Hindi. Don't send customers text from a model.

**Change the database.** Add the next numbered file to `migrations`. It runs once, when the server starts. Never edit a file that
has already run on the live database.

**Add a staff route.** Give it the narrowest role in its signature (`Sell`, `Stock`, `Parts` and so on in `main.py`), add its call to
`web/src/lib/api.ts`, and test that a role without access gets a 403.

**Change how messages are read or matched.** Score it before and after with `uv run python ../evals/orders.py` in `api/`. That
calls Claude and costs a few cents.

**Use another payment company.** Write a class with the same methods as `Razorpay` in `pay.py`.

## Keys and private data

- Keys go in `.env`, which git ignores. Never put one in code, a test, a commit message or a screenshot.
- Use made-up names, numbers such as 90000 00001 and invented shops in tests and pictures. No real customer's data goes in the repo.
- Before committing, look through `git diff --cached`. A key that was ever pushed has to be replaced, because deleting it leaves it in
  the history.
