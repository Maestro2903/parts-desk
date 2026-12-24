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
  api --> twilio["Twilio Verify<br/>sign-in codes"]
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
3. `extract.py` sends the text to Claude, with the rules in `prompts/`, and gets back an intent, a language and a list of items. Voice notes and photos become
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
| An invented price | The model's output has no price, and replies come from templates |
| Seeing someone else's orders | They open only after a code sent to that phone |
| Guessing a code | Five tries, then a new code is needed |
| Talking the AI into something | It has no tools and can only fill in a list of parts |
| A faked payment | Razorpay's signature is checked, or Razorpay is asked directly. The amount must match |
| Refunding twice | Each refund has a fixed key, so a retry can't send the money again |
| A bill changing later | Each bill keeps its own copy of everything printed on it |

## Limits on the AI

Claude has one job: turn a message or photo into a list of parts. Its instructions are plain files in `api/app/prompts`.
`rules.md` holds the limits and goes first in every request. `orders.md` and `photos.md` describe the two tasks.

A prompt can be talked around, so the code doesn't rely on it:

- Claude has no tools. It can't open the database, send a message or see another customer.
- It can only fill in a fixed form, which has no place for a price, a discount, stock or an approval.
- An item that shares no word with the customer's message is dropped. Long text, large quantities and lists over 40 items are cut.
- Customers never see a sentence it wrote. Replies come from `replies.py`.
- Each customer and the whole shop have daily message limits.

So the worst a trick can do is put a wrong part in a draft, which staff see before anything is confirmed.

## Signing in to the chat

```mermaid
sequenceDiagram
  participant C as Customer
  participant B as Backend
  participant T as Twilio Verify
  C->>B: Name and phone number
  B->>B: Check the limits
  B->>T: Send a code to this number
  T-->>C: Text with 6 digits
  C->>B: The 6 digits
  B->>B: Count the try
  B->>T: Is this code right?
  T-->>B: Approved
  B-->>C: A key for 30 days
```

Twilio makes the code and checks it, so the backend never sees the right one. `login.py` has the rules:

- A code lasts 10 minutes, works once and allows five tries.
- A number can get one code every 30 seconds and five an hour. The whole shop can send 200 a day (`CODES_PER_DAY`), because each
  one costs money.
- One connection can ask for 20 an hour.
- Only Indian numbers get a text.
- The browser keeps a random key, and the database only a hash of it. Signing out deletes it.

If staff change a customer's number, the new one isn't confirmed until a code has been sent to it.

The same number always opens the same orders. Without Twilio's keys the code is shown on the screen, which is
only a demo and proves nothing, so each sign-in starts empty and can't see orders made earlier with that number. Demo sign-ins
stop working once Twilio is set up.

## How a bill is made

```mermaid
flowchart LR
  paid["Paid in full"] --> bill["Bill made once,<br/>with the next number"]
  handed["Handed over, sent,<br/>or made by staff"] --> bill
  bill --> kept[("Copy of everything<br/>printed on it")]
  kept --> page["Customer's page<br/>and staff preview"]
  kept --> pdf["PDF"]
  bill -- "cancelled later" --> credit["Credit note"]
  credit --> kept
```

`billing.py` works out the GST inside each price and saves the names, parts, tax and total with the bill. The number is taken in the
same transaction, so there are no gaps. If the shop later changes its name, address or prices, old bills stay as they were.

`BillPaper` shows a bill on the customer's page, in the staff preview and on the Bill setup page. `pdf.py` draws the PDF from the
same saved copy. The total in words is the only thing added when a bill is shown, and it is worked out from the saved total.
Printing uses the PDF, so the paper and the file match.

## The two sites

Everything a page shows comes from the backend through `lib/api.ts`. The pages hold no prices or rules of their own.

```mermaid
flowchart LR
  subgraph Orders page
    list["List<br/>OrdersPage"] --> sheet["Order<br/>OrderSheet"]
    list --> side["Messages and history<br/>SidePanel"]
  end
  sheet -- "change, with the version it saw" --> api["Backend"]
  side -- "message to the customer" --> api
  api -- "the order as it is now" --> list
```

- **New orders.** The orders page asks for news every 10 seconds, and stops after 10 minutes without a mouse or key, so the
  database can sleep.
- **Changes.** After each change the page shows the order the backend sent back. If someone else changed it first, the page loads
  the latest one and says so.
- **Screen sizes.** From 1440 px the list, the order and the messages are side by side. Below that the messages open in place of the
  order, and on phones each is its own screen. The chat has the parts list beside it on wide screens and in a drawer on
  small ones.
- **Lines.** On computers, the bars above and below each column are 56 px (`h-14`), so they form one line across the page.
- **Movement.** Colours, speeds and curves are in `globals.css`. `Glide` slides the highlight of tabs and menus, and `useRows` moves list
  rows to their new place. All of it stops for people who ask their device for less motion.
- **Keyboard.** The focus ring appears for people using Tab, and stays hidden after a mouse click (`FocusMode`).

## Data

About 25 tables, made by the numbered files in `api/app/migrations`.

| Group | Tables |
|---|---|
| Conversation | `customers`, `chat_sessions`, `chat_codes`, `messages`, `message_media`, `clarifications` |
| Orders | `orders`, `order_lines`, `order_events`, `offers` |
| Catalogue | `parts`, `part_aliases`, `part_fitments`, `part_images`, `part_changes` |
| Money | `payments`, `bills`, `bill_counters`, `shop_profile`, `shop_logos` |
| Parcels | `shipments` |
| Staff and running | `staff`, `staff_sessions`, `alerts`, `model_calls`, `shop_settings` |

Money is stored in paise as whole numbers. `order_events` records who did what to an order, and `part_changes` does the same
for stock and prices.

An order starts as `collecting` while a question is open, then `awaiting_approval`, and ends as `confirmed`, `rejected` or
`cancelled`. Paying, handing over and sending are recorded separately, since they can happen in any order.

## Staff accounts

Staff have a login ID, a password and a role. Passwords are salted scrypt hashes, and the browser holds a random session key
that the server stores only as a hash. The backend checks the role on every request, so hiding a button in the page is only
for tidiness. Each bill page has a long random address and
needs no sign-in, so a customer can open it from a WhatsApp message.

## Choices worth knowing

- Photos and voice notes are kept in PostgreSQL, because the free server's disk is wiped on every deploy. Voice notes and customer
  photos are deleted after 30 days.
- The whole catalogue is read for every match. That's fine for hundreds of parts. Thousands would need an index.
- Search by meaning, with pgvector, is built and tested with fake vectors but has never run with the real model.
- The backend runs as one process. The alert timer, the staff password limits and the limit for each connection live in its memory, so a second copy would need them
  moved into the database.
