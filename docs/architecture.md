# Architecture

```mermaid
flowchart LR
  customer([Customer]) --> chat["Chat site"]
  phone([WhatsApp]) --> chat
  razorpay([Razorpay]) --> chat
  staff([Shop staff]) --> desk["Staff site"]
  chat --> api["FastAPI backend<br/>on Render"]
  desk --> api
  api --> db[("PostgreSQL<br/>on Neon")]
  api --> claude["Claude<br/>text and photos"]
  api --> eleven["ElevenLabs<br/>voice notes"]
  keep["Cloudflare Worker"] -. "every 10 minutes" .-> api
```

The chat site and the staff site are one Next.js app on Vercel. `web/src/proxy.ts` looks at the address and decides which
pages exist there, so the staff pages are a 404 on the chat address. Browsers never reach the backend directly. The app's
`/api` route passes each call on and adds a shared secret, and the backend answers 404 without it.

## From message to order

```mermaid
flowchart TD
  arrive["Message arrives"] --> saved{"ID seen before?"}
  saved -- yes --> stop["Stop"]
  saved -- no --> open{"Is a question open?"}
  open -- no --> read["Claude lists items,<br/>quantities and bike"]
  read --> match["Code matches each item<br/>and scores it"]
  match -- clear --> draft["Draft with prices and total<br/>from the database"]
  match -- unclear --> ask["Ask one question"]
  open -- yes --> answer["Read the answer"]
  answer --> draft
  draft --> person["Staff approve or change it"]
  person --> confirm["Check stock and price again,<br/>take the stock, confirm"]
```

1. The message is saved with the ID it came with. Each channel's IDs are unique in the database, so a repeat finds the saved one
   and stops. WhatsApp gets its answer as soon as the message is saved, before it is read.
2. Messages from one customer are handled one at a time, under a lock. Each is one transaction, so a crash leaves nothing half
   done. Unfinished messages are picked up when the server starts, up to three tries.
3. `extract.py` sends the text to Claude and gets back an intent, a language and a list of items. Voice notes and photos become
   text first (`media.py`) and then take the same path.
4. `matching.py` compares each item with part names and the names customers use for them. It asks when the best score is under
   0.82, or when the next part is within 0.08 of it.
5. An order gets one question at most. The database allows only one per order.
6. `orders.py` fills in the prices and the total, and the order waits for staff.
7. Approving locks the order, checks price and stock again, takes the stock and queues the confirmation in one transaction.

The steps are a small LangGraph graph in `graph.py`. It keeps nothing itself; everything that has to survive is in PostgreSQL.

## What stops mistakes

| Mistake | What prevents it |
|---|---|
| One message, two orders | Unique message IDs, and one order per message |
| Confirmed without approval | A check in the database |
| Two confirmations | A unique index on the confirmation message |
| Selling more than there is | Stock can't go below zero, and is checked again on approval |
| Two people changing one order | Each change sends the version it saw, and an old one is refused |
| A made-up price | The model's output has no price, and replies come from templates |
| A faked payment | Razorpay's signature is checked, or Razorpay is asked directly. The amount must match |
| Refunding twice | Each refund has a fixed key, so a retry can't send the money again |
| A bill changing later | Each bill keeps its own copy of everything printed on it |

## Data

About 25 tables, made by the numbered files in `api/app/migrations`.

| Group | Tables |
|---|---|
| Conversation | `customers`, `messages`, `message_media`, `clarifications` |
| Orders | `orders`, `order_lines`, `order_events`, `offers` |
| Catalogue | `parts`, `part_aliases`, `part_fitments`, `part_images`, `part_changes` |
| Money | `payments`, `bills`, `bill_counters`, `shop_profile`, `shop_logos` |
| Parcels | `shipments` |
| Staff and running | `staff`, `staff_sessions`, `alerts`, `model_calls`, `shop_settings` |

Money is stored in paise as whole numbers. `order_events` records who did what to an order, and `part_changes` does the same
for stock and prices.

An order starts as `collecting` while a question is open, then `awaiting_approval`, and ends as `confirmed`, `rejected` or
`cancelled`. Paying, handing over and sending are recorded separately, since they can happen in any order.

## Signing in

Staff have a login ID, a password and a role. Passwords are salted scrypt hashes, and the browser holds a random session key
that the server stores only as a hash. The backend checks the role on every request, so hiding a button in the page is only
for tidiness. Customers don't sign in. The web chat uses a random session key, and each bill page has a long random address.

## Choices worth knowing

- Photos and voice notes are kept in PostgreSQL, because the free server's disk is wiped on every deploy. Voice notes and customer
  photos are deleted after 30 days.
- The whole catalogue is read for every match. That's fine for hundreds of parts. Thousands would need an index.
- Search by meaning, with pgvector, is built and tested with fake vectors but has never run with the real model.
- The backend runs as one process. The alert timer and the sign-in limits live in its memory, so a second copy would need them
  moved into the database.
