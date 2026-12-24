# Parts Desk

An agent that takes spare part orders by chat in Tamil, Hindi, English or a mix. It works out the
parts and quantities, asks one question if it isn't sure, and drafts an order. Shop staff approve
the order before the customer gets a confirmation.

Try it: https://parts-desk-lake.vercel.app

The shop, prices, stock and customers are all made up.

## Status

| Step | State |
|---|---|
| 1. Text orders in a web chat | Working |
| 2. Staff approval dashboard | Working, at `/shop` |
| 3. Voice notes, comparing speech models on Tamil | Not started |
| 4. Test set of 150 real messages | Not started, so there are no accuracy figures yet |
| 5. WhatsApp number, then photos | Not started |
| 6. Logs, alerts, results | Not started |

## How a message becomes an order

1. The message is saved under its unique ID. A repeat of the same message stops here.
2. Claude lists the items, quantities and bike. Its output has no field for price or stock.
3. Code matches each item to the catalogue and scores the match.
4. If a line is unclear, the customer gets one question. Anything still unclear goes to staff.
5. Code adds prices, stock and the total from the database, and the order waits for approval.
6. Approval checks price and stock again, takes the stock and confirms, all in one transaction.

The database enforces the main rules itself: one order per message, no confirmation without an
approver, one question per order, and no negative stock.

## The pages

- `/` shows how a message becomes an order.
- `/chat` is the customer's side. The order appears in the chat as a bill and turns yellow once the shop confirms it.
- `/shop` is where orders are checked, corrected and approved, 20 to a page.
- `/shop/overview` has sales, best sellers and low stock for 7, 14 or 30 days, compared with the days before.
- `/shop/stock` lists every part, with search, filters, sorting and pages. Opening a part shows its photo, orders, the
  names customers use for it, and a history of every sale, delivery and change.
- `/shop/customers` lists who has ordered, how often and how much. Only staff can open it.

What staff can do with stock:

- Add a part, or edit its name, brand, category, price, cost, shelf, bikes and notes. The part number is fixed.
- Add a photo. It is shrunk in the browser, then checked and saved again by the server, which drops camera details
  such as location. Photos live in the database, because the server's own disk is wiped on every deploy.
- Change stock with a reason: delivery, return, damage, loss or a fresh count.
- Tick several parts to change prices by a percentage, set the low level, or archive them.
- Download the list, edit it as a spreadsheet and upload it. Every change is shown before anything is saved.

Cancelling a confirmed order puts its parts back in stock and tells the customer. Cost, shelf and notes are never sent to
visitors.

All of these share one frame (`web/src/components/AppShell.tsx`), so the sidebar stays put between them.

Staff sign in with `STAFF_API_TOKEN`. They see every order, and can add parts, change prices and counts, and teach
the matcher new names. A visitor who hasn't signed in sees only the orders from their own chat, can't edit stock, and
gets shop totals with no customer details. Demo stock refills a day after it was last sold, back to the last count
staff set.

The overview starts with 84 made-up past orders. Set `SAMPLE_HISTORY=false` before the first start to leave them out.

Shortcuts: Cmd+K to go anywhere, Cmd+B to shrink the sidebar. On `/shop`, arrows or J/K to move, Cmd+Enter to approve,
D to decline, / to search.

## Run it

Needs Docker, [uv](https://docs.astral.sh/uv/), Node 24 and pnpm.

```sh
cp .env.example .env            # set STAFF_API_TOKEN; ANTHROPIC_API_KEY is optional
docker compose up -d db
cd api && uv run uvicorn app.main:app --reload
cd web && pnpm install && pnpm dev    # http://localhost:4321
```

Without a Claude key, a simple rule-based reader handles messages, and tests always use it.

```sh
cd api && uv run pytest               # needs the database running
cd web && pnpm check && pnpm build
```

## Hosting

- `web/`: Next.js on Vercel. Its `/api` route forwards to the backend.
- `api/`: FastAPI and LangGraph in Docker on Render's free plan.
- `keepalive/`: a Cloudflare Worker that calls `/healthz` every 10 minutes, because Render's free
  servers sleep after 15. Vercel's free schedules can't run that often. The route doesn't touch the
  database, which lets Neon sleep.
- Database: PostgreSQL with pgvector on Neon.

## Known limits

- Meaning-based search is built and tested with fake vectors. It hasn't run with the real model.
- "Both mirrors" is treated as unclear and asked about.
- Tamil and Hindi replies need a check by a native speaker.
- The whole catalogue is loaded for each match. That is fine for hundreds of parts, not thousands.
