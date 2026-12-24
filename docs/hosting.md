# Hosting

Hosting is on free plans. Claude, ElevenLabs and Twilio charge for what is used.

| Part | Where | Goes live |
|---|---|---|
| `web/` | Vercel, one project with two addresses | By itself after a merge to `main` |
| `api/` | Render, Docker | By itself after a merge to `main` that changes `api/` |
| Database | Neon, PostgreSQL with pgvector | Changes run when the backend starts |
| `keepalive/` | Cloudflare Worker | By hand, with `wrangler deploy` |

Render's free servers sleep after 15 minutes without a visit. The Worker calls `/healthz` every 10 minutes to prevent that, since
Vercel's free schedules can't run so often. `/healthz` doesn't touch the database, so Neon can still sleep.

## Putting a change live

1. If there is a new migration, try it on a Neon branch first. That is a copy of the live database, and can be deleted after.
2. Wait for the checks to pass, then merge the pull request. Render starts building right away and doesn't wait for them. It
   switches over when the new backend is healthy.
3. Vercel builds the site from the same merge. The project's root folder has to be `web`.
4. Sign in on the live site and open the page you changed.

If a change touches both sides, one is live a minute or so before the other, so pick a quiet time.

## Setting it up from nothing

1. Make a Neon database and copy its connection string.
2. On Render, make a Blueprint from `render.yaml` and fill in the values it asks for. Use long random strings for
   `STAFF_API_TOKEN` and `PROXY_SECRET`.
3. On Vercel, make a project from the repo with `web` as its root folder. Set `API_URL` to the Render address, the same `PROXY_SECRET`, and
   `NEXT_PUBLIC_CHAT_URL` to the customer address. Add a second address for staff.
4. On Render, set `CHAT_URL` to the customer address and `STAFF_URL` to the staff one.
5. Put the Render address in `keepalive/wrangler.jsonc` and deploy the Worker. Its optional `PUSH_TOPIC` secret sends an alert to a
   phone when the server is down.

To text customers their sign-in codes, run `uv run python -m app.twilio_setup` in `api/`. It makes the Twilio
service, texts you a test code and saves three settings in `.env`. Copy `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and
`TWILIO_VERIFY_SID` to Render. A trial account only texts numbers you have verified with Twilio, so upgrade it before customers
use the chat. In December 2026 one text to India cost $0.083, and Twilio adds $0.05 for each successful sign-in.

Razorpay's webhook address and secret are on the Bill setup page, and the WhatsApp page walks through connecting a number. Set
`SAMPLE_HISTORY=false` and `SHOW_CODES=false` before the first start if this is for a real shop. The first one adds invented past
orders, and also refills stock a day after it was last sold.
