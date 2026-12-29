# Stampcard

**A free digital version of the "buy 10 coffees, get 1 free" paper card, for coffee shops and other local businesses.**

### [Try the live demo](https://kandarpporwal1303-prog.github.io/stampcard/)
Type in a shop name, pick colors and tap the button to add stamps. The demo doesn't save anything.

![Signing up, the customer's card, a reward ticket, and the staff screen](docs/images/phones.png)

## What's the point?
Paper punch cards get lost or left at home, and the shop can't tell whether they bring people back. Stampcard puts the card on the customer's phone and shows the shop how many customers return. Customers don't download an app or make an account.

It works for any place people visit often: coffee shops, barbers, pizza places, bakeries, nail salons.

## How it works
1. **The customer signs up by themselves.** They scan a sign on the counter and type their first name. Their card opens right away with a QR code only they have.
2. **Staff scan that code** when the customer pays. The scan adds one stamp, and it shows up on the customer's phone within a few seconds.
3. **The 10th stamp makes a ticket** with its own QR code. Staff scan the ticket, give the free coffee, and the ticket is used up.

## How it stops cheating
- Only staff who logged in with the shop's PIN can add stamps or use tickets.
- Every ticket works once. Screenshots and copies stop working after the first scan.
- Every ticket has a dollar limit (**$4** unless you change it), shown to the customer and to staff.
- Scanning the same card again within a minute doesn't add a stamp by accident. Staff can still add one on purpose for a second drink.

The app can't see what the customer ordered, so staff need to check the price against the limit.

## What can I do with it?
- **You own a shop:** run it for your own customers.
- **You want to earn money:** set it up for shops near you and charge them a monthly fee. One copy of the app can run many shops, each with its own name, colors, reward and staff PIN.
- **You write code:** copy it, change it and build on it.

## Where do I start?
| I want to... | Go to |
|---|---|
| See what it looks like | [Live demo](https://kandarpporwal1303-prog.github.io/stampcard/) |
| Run it on my own computer | [Try it on your computer](#try-it-on-your-computer) |
| Use it with real customers | [Put it online with Render](#put-it-online-with-render) |

The code is free. Running it for real customers needs paid hosting, about $7.25 a month on Render when this was written (December 2026).

## What you get
- An admin page to add shops, change their look, see stats and pause a shop
- A counter sign with a QR code, ready to print
- A staff scanner with a PIN login, stamps on scan, one-time tickets and an undo button
- Cards that open in the browser on iPhone and Android
- Apple Wallet support for cards and tickets, which has **not been tested with a real Apple account yet**

<details><summary>See the admin page and counter sign</summary>

![Admin page](docs/images/admin.png)
![Counter sign](docs/images/sign.png)

</details>

## Pages

| Page | Who it's for |
|---|---|
| `/admin` | You: add shops, change colors, see stats, print the counter sign, pause a shop |
| `/s/shop-name` | Customers: get a card |
| `/staff/shop-name` | Staff: PIN login, scan cards and tickets, undo |
| `/t/...` | Customers: a reward ticket |

## Try it on your computer
1. Install Node.js 22.13 or newer from nodejs.org.
2. In this folder run `npm install`.
3. Copy `.env.example` to `.env`, then set `ADMIN_PASSWORD` and `SECRET`.
4. Run `npm start` and open http://localhost:3000.

Phone cameras only work on an `https` address, so test scanning after you put it online.

## Put it online with Render
1. Fork this repository.
2. On render.com, choose New > Blueprint and pick the repository. Render reads `render.yaml` and sets up the app and its disk.
3. Type a long `ADMIN_PASSWORD` when asked. Everything else fills itself in.
4. Using your own domain? Add it in Render, then set `BASE_URL` to `https://your-domain` before printing signs.

## Put it online somewhere else
Use any host that runs a Dockerfile **and has a persistent disk** (Railway, Render and Fly.io offer this).
1. Put this folder in a GitHub repository and connect it to the host.
2. Add a persistent disk (volume) mounted at `/data`. Without it, every stamp is lost when the app restarts.
3. Set `ADMIN_PASSWORD`, `SECRET`, and `BASE_URL` (your https address). Run one copy of the app, not several.
4. Get your own domain **before** printing signs. The QR codes contain the address, so changing it later breaks them.
5. Back up `/data` regularly.

## Turn on Apple Wallet (optional)
Without this, customers use the web card, which works on iPhone and Android. Wallet needs an Apple Developer account ($99 a year).
1. At developer.apple.com, go to Certificates, Identifiers & Profiles and create a **Pass Type ID**, like `pass.com.yourname.stamps`.
2. Make a key and a request, then upload `pass.csr` to create the certificate:
   ```
   openssl req -new -newkey rsa:2048 -nodes -keyout certs/pass.key -out certs/pass.csr -subj "/CN=Stamp cards"
   ```
3. Download the certificate and Apple's **WWDR G4** certificate (apple.com/certificateauthority), then convert both:
   ```
   openssl x509 -inform der -in pass.cer -out certs/pass.pem
   openssl x509 -inform der -in AppleWWDRCAG4.cer -out certs/wwdr.pem
   ```
4. Set `APPLE_PASS_TYPE_ID` and `APPLE_TEAM_ID`. On a host, upload the three files as secret files, or put them in `/data`, and point `APPLE_CERT`, `APPLE_KEY` and `APPLE_WWDR` at them. Never put them in GitHub.
5. Add a card and a ticket to a real iPhone, scan them, and check that both update in Wallet **before selling this feature**. The certificate expires after about a year, so set a reminder.

## Not included
- Google Wallet passes (Android customers use the web card).
- Billing. The monthly price is only a note for you; charge shops with Stripe, Square or an invoice.

## Tests
`npm test` (needs `openssl` and `unzip`).

## License
MIT. Free to use, change and sell.
