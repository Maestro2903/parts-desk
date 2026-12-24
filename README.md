# Parts Desk

Parts Desk takes spare part orders for a two-wheeler shop over chat. A customer types, sends a voice note or takes a
photo, in Tamil, Hindi, English or a mix of them. The app works out the parts and quantities, asks one question if
something is unclear, and drafts the order. Someone at the shop checks it and approves it, and only then does the
customer get a confirmation.

![Staff checking an order that a customer wrote in Tamil with English letters](docs/images/orders.webp)

Try it: customers order at [metadesk-chat.vercel.app](https://metadesk-chat.vercel.app), and staff sign in at
[metadesk-app.vercel.app](https://metadesk-app.vercel.app). The first message after a quiet spell can take a few seconds.

The shop, its prices, its stock and all its customers are made up.

## Why it works this way

Mechanics order parts the way they talk: "anna pulsar 150 ku brake pad rendu venum". A language model reads that well, but
it will also state a price or promise stock it knows nothing about. So Claude only lists what was asked for. Its output
has no field for a price, and every price, stock check and total comes from the database.

The rest follows from a few rules:

- Nothing is confirmed until a person approves it, and the database refuses a confirmed order without an approver.
- The same WhatsApp message never makes two orders, however often it is delivered.
- When the match is weak the customer gets one question. If it's still unclear, it goes to staff.
- Customers only ever read text written in `api/app/replies.py`, never text from a model.

## What it does

| | |
|---|---|
| ![A customer's order in the web chat](docs/images/chat.webp) | ![A question with two mirrors to choose from](docs/images/chat-question.webp) |
| An order in the web chat, waiting for the shop | "Jupiter side mirror 2" could be left or right, so it asks |
| ![Sales, best sellers and low stock](docs/images/overview.webp) | ![The stock list](docs/images/stock.webp) |
| Sales, best sellers and what is running low | Every part, with photos, history and bulk edits |

After approval the customer gets a link to pay by Razorpay, UPI or cash, and finds the bill there afterwards. Bills follow
the shop's GST setting, with HSN codes checked against the official list. Orders can be collected, or sent by post, courier
or lorry with a label and the e-way bill file.

<p>
  <img src="docs/images/bill-phone.webp" width="300" alt="A paid tax invoice on a phone">
  <img src="docs/images/chat-phone-dark.webp" width="300" alt="An order written in Tamil, on a phone in dark mode">
</p>

There is also a team page with four roles, phone alerts for orders left waiting, offers for when stock is short, and part
payments. [Running the shop](docs/shop-guide.md) covers all of it.

## Run it on your computer

You need Docker, [uv](https://docs.astral.sh/uv/), Node 24 and pnpm.

```sh
cp .env.example .env            # then set STAFF_API_TOKEN to a password of your own
docker compose up -d db
cd api && uv run uvicorn app.main:app --reload
```

In a second terminal:

```sh
cd web && pnpm install && pnpm dev
```

Staff sign in at http://localhost:4321 with the ID `owner` and that password. The customer chat is at
http://chat.localhost:4321. No other keys are needed: without a Claude key, a simple rule-based reader handles messages.

## How well it reads orders

On 60 messages kept apart while tuning it, it got 58 right and asked an unneeded question on the other 2. All of them
were written for this project, so expect lower numbers from real customers. Voice is much weaker, and staff check every voice
order against the recording. [All the results](docs/results.md) are written down, including the bad ones.

## Where it stands

Working: chat orders, voice notes and photos on the web, staff approval, stock, payments and refunds with Razorpay's test keys,
bills, parcels and alerts.

Still open:

- WhatsApp runs on a test number that works with one phone. A real number needs a Meta business account.
- No real customer messages have been tested, and no real money has moved.
- The e-way bill file follows the published format, but nobody has uploaded one to the government site yet.
- The Tamil and Hindi replies need a check by a native speaker.
- GST rates and HSN codes should be confirmed by an accountant before a real shop uses them.

## Documentation

| Page | What's in it |
|---|---|
| [Running the shop](docs/shop-guide.md) | Every staff page, roles, payments, bills, parcels, WhatsApp, alerts |
| [Architecture](docs/architecture.md) | How a message becomes an order, the data, and what stops mistakes |
| [Development](docs/development.md) | Setup, settings, where the code is, tests, how to add things |
| [Hosting](docs/hosting.md) | Vercel, Render, Neon and Cloudflare, and how a change goes live |
| [Results](docs/results.md) | How well messages and voice notes are understood |

Built with FastAPI, LangGraph, PostgreSQL, Next.js and Claude Haiku 5.5.
