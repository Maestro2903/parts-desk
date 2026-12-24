# Running the shop

What each page does, and the rules behind orders, money and parcels.

- [The staff pages](#the-staff-pages)
- [Stock](#stock)
- [Who can do what](#who-can-do-what)
- [Reaching the customer](#reaching-the-customer)
- [Payments and bills](#payments-and-bills)
- [Sending an order](#sending-an-order)
- [WhatsApp](#whatsapp)
- [Voice notes and photos](#voice-notes-and-photos)
- [Alerts](#alerts)
- [Known limits](#known-limits)

## The staff pages

- `/login` is the only page that opens without a password.
- `/shop` is where orders are checked, corrected and approved, 20 to a page. On screens under 1440 px wide, the Messages button
  opens the customer's messages in place of the order.
- `/shop/overview` has sales, best sellers and low stock for 7, 14 or 30 days, compared with the days before.
- `/shop/alerts` lists what needs attention and sets up phone alerts.
- `/shop/stock` lists every part, with search, filters, sorting and pages. Opening a part shows its photo, orders, the
  names customers use for it, and a history of every sale, delivery and change.
- `/shop/payments` lists what is still to collect, what was paid and what must go back.
- `/shop/bills` keeps every bill and credit note. Click one to read it, print it or save the PDF, and use the left and right
  arrow keys to go through them. Each month has a spreadsheet and an HSN summary.
- `/shop/billing` has the logo and details on the bills, GST, the UPI ID and the Razorpay setup, with a live preview.
- `/shop/hsn` checks every part's HSN code against the official list, and fixes many parts at once.
- `/shop/team` is where the owner gives each person a login ID, a password and a role, or turns them off.
- `/shop/account` is where people change their own password.
- `/shop/customers` lists who has ordered, how often and how much.
- `/shop/whatsapp` shows whether WhatsApp is connected, and how to connect it.

Shortcuts, with Ctrl in place of Cmd on Windows: Cmd+K to go anywhere, Cmd+B to shrink the sidebar. On `/shop`,
arrows or J/K to move, Cmd+Enter to approve, D to decline, / to search. Rest the mouse on Approve or Decline to see its key.

## Stock

![The stock list, with parts that are low or out marked](images/stock.webp)

- Add a part, or edit its name, brand, category, price, cost, shelf, bikes and notes. The part number is fixed.
- Add a photo. It is shrunk in the browser, then checked and saved again by the server, which drops camera details
  such as location. Photos live in the database, because the server's own disk is wiped on every deploy.
- Change stock with a reason: delivery, return, damage, loss or a fresh count.
- Tick several parts to change prices by a percentage, set the low level, or archive them.
- Download the list, edit it as a spreadsheet and upload it. Every change is shown before anything is saved.

In the demo, stock refills a day after it was last sold, back to the last count staff set.

Cancelling a confirmed order puts its parts back in stock and tells the customer. Cost, shelf and notes are never sent to
customers.

## Who can do what

Everyone signs in with a login ID and a password. The owner's ID is `owner` until they change it, and `STAFF_API_TOKEN` always
works as the owner's password, so a forgotten one can't lock the shop out. Roles decide the rest:

| | Owner | Manager | Counter | Stockroom |
| --- | --- | --- | --- | --- |
| Take, change and approve orders, write to customers | yes | yes | yes | |
| Take payments, make and open the list of bills | yes | yes | yes | |
| Pack, hand over and send parcels | yes | yes | yes | yes |
| Count stock | yes | yes | | yes |
| Discounts, cancelling and refunds | yes | yes | | |
| Add parts, change prices and HSN codes, see costs | yes | yes | | |
| Overview, WhatsApp and the monthly spreadsheet | yes | yes | | |
| Team and Bill setup | yes | | | |

The backend checks the role on every request, so a new role counts at once.
Passwords are stored as salted scrypt hashes. Signing in gives the browser a random key that lasts 7 days and ends on
signing out, on a new password or when the person is turned off. Ten wrong passwords from
one connection block it for 15 minutes.

## Reaching the customer

- **Phone number.** WhatsApp customers are reached on their own number. Web chat customers sign in with their name, their number
  and a code sent to it before their first message. An order taken in person needs a number too. Staff see it on the order, with
  buttons to call or open WhatsApp.
- **When a customer can't sign in.** Codes run out after 10 minutes, and a number can get five an hour. If the text doesn't
  arrive, take the order with "New order" instead.
- **Writing to them.** Staff can write under an order's messages, or pick a prepared question in the customer's language.
  The customer's next message goes to staff as the answer and never changes the order. Later messages are read as orders again.
- **Orders in person.** "New order" on the Orders page is for someone who calls or walks in. It goes through the same
  approval, stock check and bill. Nothing is sent, since there is no chat, but staff can share the payment link themselves.
- **What needs work.** "To approve" can show only orders that need a look or whose stock is back, Customers can show only
  those who owe, and Overview shows the money still to collect.
- **Names and notes.** Staff can rename a customer, change the number and keep a private note, which shows on their orders.
- **No answer.** Orders waiting on a question have their own tab. Staff can ask again, or finish the order themselves.
  An alert appears after 30 minutes of silence, and when a customer replies to staff.
- **Cancelling.** Customers can cancel in the web chat, or by sending just "cancel", until they pay, get a bill or collect the
  parts. After that the shop is asked, and staff cancel the order or keep it.
- **WhatsApp's 24 hours.** WhatsApp blocks messages to someone who last wrote over a day ago, so the box is replaced by a note
  to call them.

## Payments and bills

Approving an order sends the customer a link to its own page, `/bill/{token}` on the chat address. They pay there, and find
the bill there afterwards, on screen and as a PDF. A cancelled order shows its credit note, with the first bill beside it. The
long random token is the only key to that page.

![A saved bill open on the Bills page](images/bills.webp)

A bill is an A4 page on a computer, on paper and in the PDF. On a phone it is a narrow card, so nobody has to zoom.

| Way to pay | Who confirms it |
|---|---|
| Razorpay link: UPI, card or net banking | Razorpay. The order turns to paid and the bill goes out by itself |
| The shop's own UPI ID, by QR code or app | Staff, after checking their UPI app |
| Cash, card machine or bank transfer | Staff, with "Mark as paid" |

How money is kept right:

- An order counts as paid only after a signed message from Razorpay, or after asking Razorpay directly. Coming back from the
  payment page proves nothing. Open links are also checked every 5 minutes, in case a message was missed.
- The amount comes from the database and must match exactly. The same event can arrive twice without effect.
- Two taps on "Pay now" give one link. Taking cash or cancelling closes the link first, and stops if it was just paid.
- Cancelling a paid order sends an online payment back once, however often it is retried. Staff hand back cash themselves.
- Paying after the order was cancelled, or paying twice, is shown to staff with a button to return the money.

Bills:

- A bill is made at payment or when the parts are handed over, whichever comes first, and never changes after that.
  Cancelling later makes a credit note.
- Numbers such as `PD/26-27/0001` have no gaps and start again each April.
- The title follows the shop's GST setting: bill, tax invoice or bill of supply. Prices include GST, and tax is worked out from
  them. GST rates and HSN codes are the shop's to check with an accountant.
- A GST bill of ₹50,000 or more waits for the customer's name and address.

When stock is short:

- Stock is checked again each time an order is opened, not only when it was drafted. The order then shows a message to the
  customer, already written in their language, with what is there and the new total. Staff can change the quantity, offer
  another part or add a note. Nothing goes out until they press Send.
- The customer can say yes, wait, or cancel, by tapping or typing. Anything else they write goes to staff, and the choices
  still work.
- A yes only changes the draft, and staff approve it as usual. They are warned if the stock or a price moved meanwhile.
- If nothing is left, the customer is only asked whether to wait. An alert appears when stock is back for an order that waits.
- With no answer after 30 minutes there is an alert. Staff can ask again, or record what they heard on the phone.
- Changing, approving or declining the order closes the question, so a late tap does nothing.
- Offered parts are kept for that customer for 24 hours, and for 24 more once they say yes. Meanwhile nobody else's order can
  use them, and the public list counts them as gone. They are let go when the time is up, or when the order is changed or closed.

Discount and delivery:

- Staff can add either before approving. The server works out the total, and refuses a discount that leaves less than ₹1.
- A discount is shared across the parts on a GST bill, which lowers the tax too. Delivery is its own line, taxed at the rate
  of the costliest part. Check that rule with an accountant.
- An order with a delivery charge asks for an address, as described under [Sending an order](#sending-an-order).

After approval:

- "Ready to collect" tells the customer to come, with the shop's address. "Hand over" records that they took the parts.
- The Confirmed tab can show only orders still to hand over, or not paid. The Customers page shows what each one owes.
- The Payments page downloads a month's bills and credit notes as a spreadsheet, with a line for each GST rate.

### Turning on Razorpay

To turn on Razorpay, set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`, then add the webhook address and secret shown on
`/shop/billing`. Set `CHAT_URL` and `STAFF_URL` if the addresses change.

## Sending an order

An approved order can go by India Post, courier, bus or lorry, or the shop's own vehicle.

1. Staff type the address, or press "Ask the customer", which sends a link where the customer fills it in. The PIN code must
   fit the state. The address is kept for the next order.
2. Online payment waits for the address, because the state decides between CGST with SGST and IGST on the bill.
3. "Mark as sent" makes the bill and tells the customer, with the tracking number and link. The number can also be added
   later. India Post numbers have a check digit, so a mistyped one gets a warning.
4. Staff mark it as delivered, or as come back. Then it can be sent again, or cancelled to put the parts back in stock.

"Address label" prints an A6 label. Oils, sprays and batteries show a reminder to ask the carrier first, since many refuse them.

### E-way bills

Goods worth more than ₹50,000 with GST need an e-way bill before they move
([Rule 138](https://www.cggst.com/uploads/document/1754393662-rule-cgst-138.pdf)). The app won't mark such an order as sent
without one, unless it goes by India Post, which is exempt, or the shop isn't registered for GST.

- States can set a higher limit for goods that stay inside them. The owner can change it in Bill setup, after checking with an
  accountant. Between states it is always ₹50,000.
- "Get the file" makes the JSON file that [ewaybillgst.gov.in](https://ewaybillgst.gov.in) takes under Generate Bulk
  (version 1.0.0621). Staff upload it, then type the number they get back. A courier or transporter can also make the bill.
- Numbers have 12 digits, and 14 from [1 January 2027](https://taxguru.in/goods-and-service-tax/gstn-proposes-14-digit-bill-numbers-1-january-2027.html).
  Both are accepted.
- The end of an e-way bill is worked out at one day for every 200 km, and there is an alert before it runs out.
- Cancelling the order doesn't cancel the e-way bill. Staff do that on the site within 24 hours, and the order says so.

### HSN codes

![Suggested HSN codes, one line for each kind of part](images/hsn.webp)

- `api/app/data/hsn.tsv.gz` has the 21,762 goods codes from the GST portal, taken from
  [gst-master-data](https://github.com/mhdstk/gst-master-data) (MIT). A code that isn't on the list can't be saved.
- `/shop/hsn` suggests codes from the part's name, such as 8511 10 00 for spark plugs, and changes many parts at once with an
  undo. A code chosen by hand is trusted and not questioned again.
- It also shows the usual GST rate of common spare parts, and points out parts that print another rate. The rates come from the
  West Bengal tax department's [consolidated chart](https://comtax.wb.gov.in/GST/GST_PPU/CONSOLIDATED%20GST%20RATE%20CHART%20OF%20GOODS_20260416.pdf),
  up to 31 March 2026. They are in `RATES` in `api/app/hsn.py`.
- `GET /api/staff/hsn?q=brake shoe` answers with code, description and rate. The government has no public HSN API, and the paid
  ones aren't needed, because the whole list is in the app.
- The Bills page has a monthly HSN summary, split into B2B and B2C like Table 12 of GSTR-1.

## WhatsApp

Meta sends each message to `/api/whatsapp` on the chat address. The backend checks Meta's signature, saves the message,
answers Meta, and only then reads the order. Meta may send the same event again for up to 7 days, and the saved message ID
stops a second order.

- A question with choices is sent as a list to tap. Taps carry the full part name.
- Replies wait in the `messages` table until WhatsApp accepts them, and are tried three times.
- If a reply can't be delivered, staff see the reason on the order. The usual one is WhatsApp's limit of 24 hours.
- Until Meta's keys are set, `WHATSAPP_SANDBOX_KEY` connects 360dialog's free test number. It works for one phone and 25
  replies. Its events aren't signed, so they arrive at an address holding a secret made from `PROXY_SECRET`.
- Voice notes and photos are downloaded from Meta and read, and the reply quotes what was understood. The test number
  can't hand over files, so there the customer is asked to type.

## Voice notes and photos

ElevenLabs Scribe v3 turns a voice note into text, and Claude Haiku 5.5 copies the text out of a photo. That text then goes
through the same steps as a typed message, so neither can set a price or a total. Every order made this way is marked for
staff to check, and they can play the recording or open the photo beside it. Files are deleted after 30 days. Up to 100 are
read a day (`media_per_day`).

The [comparison of speech models](results.md#speech-models) explains why Scribe v3 was picked.

## Alerts

The server looks for problems every 5 minutes while customers are writing, and for 2 hours after. Then it stops, so the free
database can sleep. `/shop/alerts` checks again whenever it is opened. It notices:

- an order waiting longer than 30 minutes (`alert_order_minutes`)
- a customer message that failed three times, or a WhatsApp reply that wasn't delivered
- the reader for text, voice notes or photos failing three times in a row
- a parcel sent over 7 days ago that nobody marked as delivered, or an e-way bill about to run out on the road
- use above 80% of a daily limit, or of the WhatsApp test number's 25 replies

Staff can also get these on a phone through [ntfy](https://ntfy.sh). Each problem is pushed once, and again only if it happens
again, at most hourly. Customer names, numbers and messages are never sent. The Cloudflare Worker in `keepalive/` reports when
the server itself is down, if its `PUSH_TOPIC` secret is set to the topic shown on the Alerts page.

## Known limits

- "Both mirrors" is treated as unclear and asked about.
- Staff can record part payments, but a payment link always asks for everything that is left.
- The e-way bill file has to be uploaded by hand. The government's API needs a registered provider.
- Only Blue Dart's tracking link opens the parcel itself. India Post's page asks for the number. For others, staff paste a link.
