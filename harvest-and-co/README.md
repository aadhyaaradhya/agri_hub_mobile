# Harvest & Co.

A broker's app for matching isabgol suppliers and buyers.

- `mobile/` React Native with Expo (Android and iPhone)
- `api/` .NET 10 API. All rules about who sees what live here.
- `api-tests/` starts the real API and checks it over HTTP

## Run it on your phone (Windows laptop)

1. Install Docker Desktop and start it (it runs PostgreSQL). Without it the app still works, with its data in a file.
2. In PowerShell, in this folder: `powershell -ExecutionPolicy Bypass -File .\start.ps1`. It asks for your mobile number once, starts the database and server, and shows a QR code.
3. On the phone, on the same Wi-Fi, install **Expo Go**.
   - iPhone: sign in to Expo Go with the same free Expo account that the script asks for, then scan the QR code with the Camera app.
   - Android: scan the QR code inside Expo Go.
4. Log in with your number. In this mode the login code is shown in the app.

If the phone can't connect, open `http://<laptop address>:5080/health` in its browser. If that fails too, allow the server through Windows Firewall on private networks.

In `mobile`, deleting `.env` makes the app run with no server. It starts with sample data and keeps changes on that phone only, so two phones never see each other's entries.

## Put it in the stores

The server must be online first (next section), because installed apps need an `https://` address. Put that address in `mobile/eas.json` under `production`. Builds run in Expo's cloud, so no Mac is needed. In `mobile`:

**iPhone.** Needs a paid Apple Developer account.

1. `npx eas-cli@latest login`, then `npx eas-cli@latest init`
2. `npx eas-cli@latest build --platform ios --profile production --auto-submit`, and sign in to Apple when asked
3. The app appears in TestFlight. People on your Apple team can install it without a review.

**Android.** Needs a Google Play developer account for the store, but not for testing.

- To test: `npx eas-cli@latest build --platform android --profile preview` gives an APK to install. Set `EXPO_PUBLIC_API_URL` under `preview` first, or it runs without a server, with data kept on that phone only.
- For the store: the same with `--profile production`. Upload the first one by hand in the Play Console.

The app ID is `com.isabgolbroker.app` in `mobile/app.json`. Change it now if you want another: it can't change after the first upload.

Both stores also ask for a privacy policy page, screenshots, and a way for the reviewer to log in. Deleting an account is already in the app.

## Put the server online

Any host that runs a container and offers PostgreSQL will do. Build `api/Dockerfile` and set these as secrets on the host:

- `ConnectionStrings__Database`: for a hosted database include `SSL Mode=VerifyFull`, or what your host advises
- `Owner__Phone`, `Owner__Name`, `Owner__Company`
- the `WhatsApp__...` settings below, because login codes are sent there

### On Render and Neon, free, for trying it out

`render.yaml` in the top folder describes the server, so there is nothing to fill in but four values.

1. On neon.com make a project in Singapore and copy its connection string (`postgresql://...`).
2. Open `https://render.com/deploy?repo=https://github.com/aadhyaaradhya/agri_hub_mobile/tree/harvest-and-co`, and enter the connection string, your mobile number, your name and your company.
3. Have UptimeRobot open `https://<your address>/health` every 5 minutes. Without that, the free server sleeps after 15 minutes.

After that, a change to `api` goes online by itself once the tests on GitHub pass. While WhatsApp is not connected, `Login__CodesInLog=true` writes each login code to the log on Render, where only the owner of that account can read it. Once WhatsApp is connected the setting does nothing.

Neon's free plan can only go back 6 hours. Move to a paid plan with daily backups before real deals are kept there.

Run **one** copy of the server. A newer copy takes over by itself, and the older one stops, so a normal update is safe. The host must provide HTTPS. Turn on daily backups, and try restoring one before you rely on it.

The tables are created on first start. Each row is JSON that SQL can query:

    select data->>'Company', data->>'City' from users where data->>'Status' = 'Approved';

## Tests

`cd api-tests`, then `dotnet run`. To run them on PostgreSQL, set `TEST_DATABASE` to an empty test database. In `mobile`, `npm run typecheck`. The phone app's own tests are in `mobile/tests`; `.github/workflows/app-tests.yml` shows how to run them.

## Who sees what

| | Broker | Supplier | Buyer |
|---|---|---|---|
| Asking price | All of their own suppliers' | Only their own | Never |
| Negotiated and buying price | Yes | Never | Never |
| Selling price | Yes | Never | Only a quote sent to them |
| Names of the other side | Yes | Never | Never |
| Open quantity by grade | Yes | Yes | Yes |
| Sample code | Yes | Never | Only samples sent to them |

Each role gets its own response type in `api/Contracts.cs`. A new field must be added to a role's type on purpose before that role can see it.
Another broker's data is never returned. The super admin approves brokers but doesn't see their lots.

## Grades, samples and matching

- Types are husk, powder, seed and khakha. Purity can be any value from 1 to 100%. Mesh size is for powder.
- A buyer's purity is the lowest they accept. A lower purity can still be matched, but the broker has to confirm it. Different types never match.
- A match goes: matched, sample sent, approved, booked. Quantity is set aside only when it is booked, so several buyers can try one lot.
- Buyers know a sample by its code. The supplier is never shown the code, because a code both sides know would let them find each other.

The rules are in `api/Grade.cs` and `api/Matching.cs`.

## Supply or demand without a party

Other brokers and traders often say who the supplier or buyer is only when a deal is made. So a broker can add a lot or a demand with only a lead contact name, match it, and bargain over it.

- The lead contact is the trader or broker it came through. It is compulsory while there is no company, and it is the entry's name until then. It stays on record afterwards, and only the broker ever sees it.
- The company is added from the lot, the demand or the match: one that is there already, or a new one with every detail.
- A quote needs the buyer. Locking a deal needs both. The server refuses either without them.
- Once named, a party stays on that lot or demand. Before that, no supplier or buyer sees it and no message is sent.
- Suppliers and buyers who add their own entries are always named on them.

## Trader and broker deals

Every deal is one or the other. The account setting only decides how new deals start.

- **Trader:** buys at one price and sells at another. Earning is the difference.
- **Broker:** one price for both sides. The buyer's brokerage is added to what they pay, and the supplier's is kept back from what they get.

GST on goods starts at 5% for husk, powder and khakha and 0% for seed (`usualGst` in `mobile/src/format.ts`), and can be changed on each deal. GST on brokerage is entered separately, because brokerage is a service with its own rate. Confirm all rates with a CA. Earning is before tax and other costs. "Days" in payment terms count from delivery.

- A quote goes to one buyer. If they accept it, the deal must be booked at that price and quantity.
- A price agreed by phone is entered when booking and never reaches the buyer's app.
- Suppliers see paid or pending, never an amount.
- The app records payments. It never moves money.

The rules and all the arithmetic are in `api/Deals.cs`. `mobile/src/deal.ts` repeats the sums only for the live result while booking and for the sample data.

## WhatsApp

Each step sends a WhatsApp message in the person's own language (Gujarati, Hindi or English). Suppliers can confirm a sample, and buyers can answer a sample or a price, by tapping a button on the message. Login codes are sent there too.

Until it is connected, messages are only recorded, and the broker can read them in the app.

To connect it:

1. In Meta Business, create a WhatsApp Business account and an app with the WhatsApp product, and add a phone number for it.
2. Set these on the server as environment variables or .NET user secrets. Never commit them: `WhatsApp__PhoneNumberId`, `WhatsApp__BusinessAccountId`, `WhatsApp__AccessToken` (a permanent system user token), `WhatsApp__AppSecret`, `WhatsApp__VerifyToken` (any long random text you choose), `WhatsApp__AppLink` (where people install the app).
3. Run `dotnet run -- submit-templates` in `api` to send every template to Meta for approval. Do it again after changing any wording.
4. In the Meta app, set the webhook to `https://your-server/whatsapp/webhook` with the same verify token, and subscribe to `messages`.

The words are in `api/whatsapp.json`, with a copy in `mobile/src/api/` for the sample data (a test checks they match). Who gets what is in `api/Notify.cs`. Sending and buttons are in `api/WhatsApp.cs`.

- Nobody gets messages without agreeing. STOP turns them off, START turns them on.
- Suppliers never get an amount. A buyer gets a price only in a quote sent to them.
- Payment reminders go out at 10 am India time: to the buyer the day before, on the day, and every third day while late.
- A tap on an old quote can't accept a newer price.

## Daily rate

1. The broker adds rate contacts: traders and mills they trust. Only the broker sees who they are.
2. At 9 am India time, Monday to Saturday, contacts who agreed are asked on WhatsApp. They answer `98 520, 95 505` (purity, then rate per kg), or with a product name: `powder 95 540, seed 140`. Gujarati and Hindi words and digits work. A reply that isn't clear is never guessed at: the sender gets an example back.
3. The broker can also enter a rate heard by phone.
4. The broker publishes. Subscribers get it on WhatsApp in their language, and anyone can send RATE to see the latest.

The rules are in `api/Rates.cs`:

- A grade is published from reports only when 3 or more contacts gave it, so nobody's own price can be worked out. Otherwise the broker can publish an estimate, which is labelled as one.
- The rate shown is the median, with the lowest and highest.
- A report more than 15% from the last rate waits for the broker to confirm it.
- Booked deals are never used.
- The broker chooses who sees it: everyone, suppliers only, or nobody else.
- Correcting a published rate updates the app but doesn't message people twice.

`daily_rate` and `rate_ask` are submitted to Meta as utility templates. Meta decides the category, and marketing messages cost more.

## Before real users

- Connect WhatsApp. The API refuses to start outside Development without it, because login codes are sent there.
- Limit login codes per IP address as well as per number
- Look GST numbers up with a GST service. Today only the format and check digit are checked.

## Not built yet

GST invoices, an inbox for messages people type to the WhatsApp number (they get an automatic answer), exporting reports, and separate billing of brokerage.
For now one mobile number has one role and one broker.

## Who can do what

| Role | Can do |
|---|---|
| Super admin (`Owner:Phone`) | Everything in the owner's business, plus the admin panel: partners, all users, the usual brokerage, and who changed what |
| Partner | Everything in the owner's business. No admin panel |
| Broker | Their own separate business on the app: their suppliers, buyers, deals and brokerage. Free, after approval by the owner or a partner |
| Supplier, buyer, or both | Only their own lots, inquiries and deals |

A company is known by its GST number, which is unique and can sell, buy, or do both. A mobile number may repeat: whoever logs in with it can switch between its companies.

The server checks all of this (`Helpers.Actor` and `Admin.cs`). Hiding a button in the app is never the only protection.

## Certificate of analysis

- `mobile/src/coa.ts` holds the tests, their limits and the PDF. `api/Certificates.cs` knows the same test keys. Husk only.
- The limits come from the certificate Nehal chose as the format. They have not been checked against the USP text.
- Results are typed in from a real lab report. An empty test prints "Not tested", a failed one prints in red, and nothing is filled in by itself.
- The PDF is made on the phone and carries the broker's own heading. The manufacturer's name shows only when chosen.

## For the next APK

- Android switches its memory checker (GWP-ASan) on for about 1 in 100 app starts. On the x86_64 emulator it can crash inside
  Hermes (`android_unsafe_frame_pointer_chase`), which closes the app while it opens: 1 of 80 starts in `phone-test/starts.sh`.
  Set `android:gwpAsanMode="never"` on the application in a config plugin. That is a native change, so it needs a new APK.

## History

- Every value that is replaced on a lot, demand, sample or match (with its quote, deal and payments) is kept, one row per field, with the time. It is never shortened, because the analysis of how suppliers and buyers bargain will rest on it. `api/History.cs` does it for the server and `mobile/src/api/history.ts` for a book on the phone, where it is part of the backup.
- The app shows the last price change on a lot, a demand and a match, and all of them after a tap. Only the broker can read them.
- It starts with version 1.7.0. What was replaced before that is gone.
- A demand can hold the price the buyer offered. Only the broker enters and sees it.
