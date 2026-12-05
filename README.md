# Cynthia Fast Foods

Website for Cynthia Fast Foods: menu, meal deals and online ordering through WhatsApp.

- **Orders go to:** WhatsApp 024 010 4225
- **Call:** 050 873 9020
- **Open:** daily, 8am to 7pm

## Editing

Everything is in `index.html`. Near the top of the script you'll find:

- `BUSINESS`: phone, WhatsApp number, address, delivery fee, opening hours
- `BOOSTERS`: meal deals, "Make it a meal" offer, checkout offer, rewards, lunch deal, welcome code
- `MENU`: dish names, descriptions and prices

Commit a change to `main` and GitHub Pages republishes the site within a minute or two.

## Live site

Hosted on Vercel: https://cynthia-fast-foods.vercel.app (redeploys automatically on every push to `main`).

## Admin panel

`/admin` is the sales dashboard. Orders placed on the website are saved to Firebase (Cloud Firestore, project `cynthia-a3d2b`, collection `orders`) and appear in the admin panel instantly.

- Log in with the admin email and password created in Firebase → Authentication.
- Who can read or change orders is controlled by the Firestore security rules (Firebase console → Firestore → Rules).
- The admin panel keeps a copy of orders on the device, so it keeps working with a weak connection and syncs when back online.

## Orders app

- `/app` is the Cynthia Orders app: new orders live (with alerts) and order history. It can be installed from the browser.
- `/download` is the download page for the app.
- `android/` is the Android app. Every change in `android/` is built by GitHub Actions (`.github/workflows/android.yml`) and the APK is published to `/download/cynthia-orders.apk`.
- To keep the same signing key between Android builds, add repository secrets `CFF_KEYSTORE_BASE64` and `CFF_KEYSTORE_PASSWORD`. Without them, each build gets a new key and the old app must be uninstalled before installing a new build.

## Ordering and Bolt Food

- Website orders are placed directly on the site (saved to Firestore). WhatsApp is only a fallback if saving fails.
- `api/bolt/webhook.js` receives Bolt Food orders and saves them as `orders/BOLT-<id>` with `source: "bolt"`.
  - Needs `FIREBASE_SERVICE_ACCOUNT` (service-account JSON) set in Vercel.
  - Bolt authenticates with the token created in the admin panel (Settings → Bolt Food), stored in Firestore `config/bolt`.
  - The original Bolt message is kept in `rawBolt` so the field mapping can be adjusted once Bolt sends real orders.
- `menu.json` is the menu feed (also downloadable as CSV from admin Settings → Bolt Food). Regenerate it when the menu in `index.html` changes.

## Live order tracking and "sold out today" (Firebase rules)

Customers can follow their order on the website (Received → Cooking → On the way → Delivered).
You move an order along from the **orders app** (tap the order) or the **admin panel** (buttons in the Orders table).
In the orders app, the **Menu** tab lets you mark dishes as **sold out today**; they switch back on by themselves the next day.

Both features need two extra rules in Firebase. Open **Firebase console → Firestore Database → Rules**,
paste this block inside `match /databases/{database}/documents { ... }` (next to your existing `match /orders/...` block),
then click **Publish**. Nothing in your existing rules needs to change.

```
    // Live order tracking: only the order status is stored here, never names, phones or addresses
    match /track/{ref} {
      allow get: if true;
      allow list: if false;
      allow create: if (request.auth != null && request.auth.token.email.lower() == "daakukwaku7@gmail.com")
        || (ref.matches("CFF-[A-Z0-9]{4,8}")
            && request.resource.data.keys().hasOnly(["status", "mode", "createdAt", "updatedAt"])
            && request.resource.data.status == "received"
            && request.resource.data.mode in ["delivery", "pickup"]
            && request.resource.data.createdAt is int
            && request.resource.data.updatedAt is int);
      allow update, delete: if request.auth != null && request.auth.token.email.lower() == "daakukwaku7@gmail.com";
    }

    // "Sold out today" list shown on the website
    match /public/{doc} {
      allow read: if true;
      allow write: if request.auth != null && request.auth.token.email.lower() == "daakukwaku7@gmail.com";
    }
```

Until these rules are published, the website still takes orders normally: the tracker simply says you'll call the customer, and the sold-out switches show a short message.

## Speed

- `/sw.js` saves the website on the customer's phone, so repeat visits open instantly and the menu still opens without internet. It never touches `/admin`, `/app`, `/api` or `/download`.
- The intro loading screen only shows on the first visit of a session, and is skipped when the phone has Data Saver on.
- `site.webmanifest` lets customers add the website to their home screen.

## Prices and VAT

Menu prices on the site are before tax. The cart adds a "VAT & levies (20%)" line
(15% VAT + 2.5% NHIL + 2.5% GETFund). To change or turn it off, edit `BUSINESS.tax`
near the top of the script in `index.html` (`on`, `rate`, `label`) and the matching
`TAX` line in `admin/index.html`. Walk-in sales in the admin have a tick box to add it.

Dishes with choices (yam fried/boiled, Coke or Sprite) and extras (egg, sausage,
chicken, fish…) open a picker. Cart items are stored as `dish~choice+extra+extra`.
To mark a choice or extra sold out in the Orders app, use its id from `menu.json`
(for example `yam~fried`, `egg`, `coke-can~sprite`).

## Orders that never get lost

1. The phone saves the order straight to Firestore (9-second timeout, 2 tries).
2. If that fails, it sends the order to `/api/order`, which saves it to Firestore from Vercel's servers (2 tries).
3. If that also fails, the order stays on the phone and is retried when the phone is back online,
   every 45 seconds while the page is open, and the next time the site is opened (up to 6 hours).
   The customer also sees "Try again" and "Send on WhatsApp".
Orders use their `CFF-` reference as the document id, so retries never make duplicates.
Failures are written to the Vercel logs as `ORDER_CLIENT_FAIL` / `ORDER_RELAY_FAIL` (no names, phones or addresses).

## Ordering features

- **Order for later**: customers pick a time (today or tomorrow, within opening hours). When the shop is closed,
  people can still order ahead. The time shows at the top of the order notes as `⏰ ORDER FOR LATER: …`.
- **Location pin**: "Add my location for the rider" adds a Google Maps link to the address.
- **Notes per dish**: shown in the order notes as `Dish: note`.
- **Stamp card**: every 6th order of GH₵40+ gets a free Kalyppo (`BOOSTERS.loyalty`). Stamps are kept on the customer's phone.
- **Photos**: dish photos come from Wikimedia Commons (credited under "Photo credits" in the footer).
  Replace the `PHOTOS` entries in `index.html` with Cynthia's own photos whenever they're ready.

## Kitchen screen and reports (admin)

- **Kitchen**: big-screen board of open website and Bolt orders (New → Cooking → Ready / on the way) with
  buttons to move orders along. Late orders flash red; orders for later are blue. Keeps the screen awake.
- **Print**: prints an 80 mm ticket for any order (works with most thermal receipt printers).
- **Day report**: today's orders, income, VAT, channels, payments, top items and busiest hour; copy, print or send on WhatsApp.
