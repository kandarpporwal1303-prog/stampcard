# Stamp cards for local shops

Customers scan a sign, type their first name and get a stamp card on their phone. Staff scan the card to add a stamp. You run every shop from one admin page.

**[Try the live demo](https://kandarpporwal1303-prog.github.io/stampcard/)** (nothing is saved)

![Joining, the customer's card, and the staff screen](docs/images/phones.png)

## What it does
- **No app to download.** The card opens in the phone's browser on iPhone and Android.
- **Live updates.** A new stamp shows on the customer's phone within a few seconds.
- **Many shops, one admin page.** Each shop has its own colors, stamp picture, reward and staff PIN.
- **Undo, pause and stats** are built in, plus a counter sign to print.
- **Apple Wallet** support is included but has not been tested with a real Apple account yet.

![Admin page](docs/images/admin.png)
![Counter sign](docs/images/sign.png)

## Pages

| Page | Who it's for |
|---|---|
| `/admin` | You: add shops, change colors, see stats, print the counter sign, pause a shop |
| `/s/shop-name` | Customers: get a card |
| `/staff/shop-name` | Staff: PIN login, scan, stamp, use rewards, undo |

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
5. Add a card to a real iPhone, stamp it, and check that the Wallet card updates **before selling this feature**. The certificate expires after about a year, so set a reminder.

## Not included
- Google Wallet passes (Android customers use the web card).
- Billing. The monthly price is only a note for you; charge shops with Stripe, Square or an invoice.

## Tests
`npm test` (needs `openssl` and `unzip`).

## License
MIT. Free to use, change and sell.
