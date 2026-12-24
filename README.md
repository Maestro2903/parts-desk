<div align="center">

<img src="docs/images/logo.svg" width="84" alt="">

<h1>Parts Desk</h1>

<p>
Takes spare part orders over chat, in Tamil, Hindi or English.<br>
The shop checks every order before it is confirmed.
</p>

<p>
<a href="https://metadesk-chat.vercel.app"><b>Try the chat</b></a> &nbsp;·&nbsp;
<a href="#how-it-works">How it works</a> &nbsp;·&nbsp;
<a href="#architecture">Architecture</a> &nbsp;·&nbsp;
<a href="#getting-started">Getting started</a> &nbsp;·&nbsp;
<a href="#documentation">Documentation</a>
</p>

<p>
<a href="https://github.com/Maestro2903/parts-desk/actions/workflows/ci.yml"><img src="https://github.com/Maestro2903/parts-desk/actions/workflows/ci.yml/badge.svg?branch=main" alt="Checks on main"></a>
<img src="https://img.shields.io/badge/Python-3.13-3776AB?logo=python&logoColor=white" alt="Python 3.13">
<img src="https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white" alt="Next.js 16">
<img src="https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white" alt="PostgreSQL 17">
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/orders-dark.webp">
  <img src="docs/images/orders.webp" alt="Staff checking an order that a customer wrote in Tamil with English letters">
</picture>

</div>

## About

Mechanics order parts the way they talk: *"anna pulsar 150 ku brake pad rendu venum"*. Parts Desk reads that message, finds
the brake pad for a Pulsar 150, and drafts an order for two. If something is unclear it asks one question. Someone at the
shop then approves the order or changes it, and the customer gets a confirmation in their own language.

A language model reads messages well, but it can also invent a price. Here it only lists what was asked for. Every price,
stock check and total comes from the database.

The shop, its prices and its customers are all invented for this demo. The live chat texts real sign-in codes from a trial
account, which only reaches numbers added to it, so for now the way to try it is to [run it yourself](#getting-started).

## Features

### Orders the way customers send them

Text, voice notes and photos all work, in Tamil, Hindi, English or a mix. When a message could mean two parts, the customer
picks one. Orders also come in through WhatsApp, or staff can enter them for someone at the counter.

| An order waiting for the shop | A question when it isn't sure |
|:---:|:---:|
| ![An order in the web chat](docs/images/chat.webp) | ![Left or right mirror, as two choices](docs/images/chat-question.webp) |

### Sign in with a phone number

Customers sign in with their name, phone number and a 6-digit code sent by text. The shop gets a number it can really call, and
signing in with it again brings back earlier orders. On your own computer the code is shown on the screen, so you need no SMS
account to try it.

<p align="center">
  <img src="docs/images/sign-in-number.webp" width="300" alt="The web chat asking for a name and phone number">
  &nbsp;&nbsp;
  <img src="docs/images/sign-in-code.webp" width="300" alt="The next step, asking for the 6-digit code">
</p>

### Staff check each order in one place

The list, the order and the customer's messages sit side by side. Staff change a part or a quantity, take money off, add
delivery, and approve. On a phone these are separate screens.

<p align="center">
  <img src="docs/images/staff-phone-list.webp" width="300" alt="Orders waiting for approval, on a phone">
  &nbsp;&nbsp;
  <img src="docs/images/staff-phone-order.webp" width="300" alt="One order on a phone, with its parts, delivery and total">
</p>

### Payments and GST bills

After approval, the customer gets a link to pay with Razorpay, UPI or cash. The bill appears on the same page and as a PDF,
with GST worked out and HSN codes checked against the official list. Bills are A4 pages with the
shop's logo, and staff can open, print or save any of them. Part payments, refunds and credit notes are covered too.

![A saved bill open on the Bills page, ready to print](docs/images/bills.webp)

<p align="center">
  <img src="docs/images/bill-phone.webp" width="300" alt="A paid tax invoice on a phone">
  &nbsp;&nbsp;
  <img src="docs/images/chat-phone-dark.webp" width="300" alt="An order written in Tamil, on a phone in dark mode">
</p>

### The rest of the shop

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/overview-dark.webp">
  <img src="docs/images/overview.webp" alt="Sales by day, best sellers and parts running low">
</picture>

<br>

- Stock with photos, a full history, bulk edits and spreadsheet import
- An offer to the customer when there isn't enough stock, held for them for 24 hours
- Sending by post, courier or lorry, with address labels, tracking and the e-way bill file
- Four staff roles, each limited to its own work
- Phone alerts when an order waits too long or a message fails

## How it works

```mermaid
flowchart LR
  A["Message<br/>arrives"] --> B["Claude lists<br/>the items"]
  B --> C["Code finds<br/>each part"]
  C -->|clear| E["Prices and stock<br/>from the database"]
  C -->|unclear| D["Ask one<br/>question"]
  D --> E
  E --> F["Staff<br/>approve"]
  F --> G["Customer gets<br/>confirmation"]
```

The rules that matter most don't depend on the model behaving well:

| Rule | How it is kept |
|---|---|
| One message never makes two orders | Every message ID is unique, with one order per message |
| Nothing is confirmed without a person | A confirmed order must have an approver |
| Stock is never oversold | It can't go below zero, and is checked again on approval |
| A payment is real | Razorpay's signature is checked and the amount has to match |
| Customers never read text from a model | Every reply is a template in `replies.py` |
| The model does nothing but list parts | It has no tools, can only fill in a fixed form, and has [written limits](api/app/prompts/rules.md) |
| Nobody sees another customer's orders | They open only after a code sent to that phone |

## Architecture

```mermaid
flowchart LR
  customer(["Customer"]) --> chat["Chat site<br/>Next.js"]
  whatsapp(["WhatsApp"]) --> chat
  staff(["Shop staff"]) --> desk["Staff site<br/>Next.js"]
  chat --> api["Backend<br/>FastAPI, LangGraph"]
  desk --> api
  api --> db[("PostgreSQL")]
  api --> claude["Claude<br/>text and photos"]
  api --> eleven["ElevenLabs<br/>voice notes"]
  api --> twilio["Twilio<br/>sign-in codes"]
  api <--> razorpay["Razorpay<br/>payments"]
```

Both sites are one Next.js app on Vercel. The backend runs on Render, the database on Neon, and a small Cloudflare Worker keeps the
backend awake.

| Part | Built with | What it does |
|---|---|---|
| `web/` | Next.js 16, React 19, Tailwind CSS, shadcn/ui | Both sites. The address decides which pages exist |
| `api/` | Python 3.13, FastAPI, LangGraph | Reads messages, matches parts, and handles orders, money and bills |
| Database | PostgreSQL with pgvector | All data, including photos and the order history |
| `keepalive/` | Cloudflare Worker | Keeps the free server awake and reports when it is down |
| `evals/` | Python | Test messages, and scripts that score how well they are read |

[The architecture page](docs/architecture.md) goes further into message handling, the data and the choices behind them.

## Getting started

You need Docker, [uv](https://docs.astral.sh/uv/), Node 24 and pnpm.

**1. Get the code and choose a password**

```sh
git clone https://github.com/Maestro2903/parts-desk.git
cd parts-desk
cp .env.example .env    # set STAFF_API_TOKEN to a password of your own
```

**2. Start the database and the backend**

```sh
docker compose up -d db
cd api
uv run uvicorn app.main:app --reload
```

**3. Start the site in a second terminal**

```sh
cd web
pnpm install
pnpm dev
```

| Open | Address |
|---|---|
| Staff site, with the ID `owner` and your password | http://localhost:4321 |
| Customer chat | http://chat.localhost:4321 |

No other keys are needed. Without a Claude key, a simpler reader with fixed rules takes the orders. The
[development guide](docs/development.md) lists every setting and how to run the tests.

## How well it reads orders

| Test | Right | Needless question | Wrong |
|---|:---:|:---:|:---:|
| 60 written messages, kept apart while tuning | 57 | 3 | 0 |
| 60 spoken messages with background noise, two runs | 39 and 32 | 13 and 16 | 8 and 12 |

All of these messages were written for this project, so real ones will score lower. Voice is clearly weaker, which is why staff
are told to listen to every voice order before approving it. [See all the results](docs/results.md).

## Status

Signing in by text, chat orders, voice notes, photos, approval, stock, bills, parcels and alerts all work. Payments and refunds work with Razorpay's
test keys. Before a real shop could use it:

- [ ] Connect a real WhatsApp number. The current test number works with one phone
- [ ] Upgrade the Twilio trial account, which only texts sign-in codes to numbers verified with Twilio
- [ ] Test it on real customer messages
- [ ] Take a real payment
- [ ] Upload an e-way bill file to the government site
- [ ] Have native speakers check the Tamil and Hindi replies
- [ ] Have an accountant confirm the GST rates and HSN codes

## Documentation

| Page | What it covers |
|---|---|
| [Running the shop](docs/shop-guide.md) | Every staff page, roles, payments, bills, parcels, WhatsApp and alerts |
| [Architecture](docs/architecture.md) | How a message becomes an order, signing in, limits on the AI, and the data |
| [Development](docs/development.md) | Settings, where the code is, tests and common changes |
| [Hosting](docs/hosting.md) | Vercel, Render, Neon and Cloudflare, and how a change goes live |
| [Results](docs/results.md) | How well messages and voice notes are understood, and messages that try to trick the AI |

## Credits

The HSN list comes from [gst-master-data](https://github.com/mhdstk/gst-master-data) (MIT). Bills are set in
[Noto Sans](https://fonts.google.com/noto) (Open Font License).
