# Publish Condition Discount (no `npm run dev`, multiple stores)

## Why the app broke

Admin still pointed at a **Cloudflare tunnel** (`*.trycloudflare.com`).
That URL only works while `npm run dev` is running on your PC.
Functions were already deployed; the **embedded app UI** still needs a permanent host.

## Goal

| Goal | How |
|------|-----|
| Open app without `npm run dev` | Host Node app on Render (permanent HTTPS URL) |
| Use on many stores at once | One app URL + **MySQL** sessions (one row per shop) |
| Cart discounts | Already published via `shopify app deploy` |

---

## Step 1 — Create a MySQL database

Create an empty database (local or cloud), for example:

- Local: XAMPP / MySQL Workbench → create DB `condition_discount`
- Cloud: PlanetScale, Railway, Aiven, cPanel MySQL, etc.

Connection string format:

```env
DATABASE_URL="mysql://USER:PASSWORD@HOST:3306/condition_discount"
```

---

## Step 2 — Host the app (Render)

1. Push this project to **GitHub**.
2. Open [render.com](https://render.com) → **New** → **Blueprint** (or Web Service).
3. Select the repo (uses `render.yaml`).
4. Fill secrets when asked:

| Env var | Where to get it |
|---------|-----------------|
| `SHOPIFY_API_KEY` | Partners → Apps → Condition Discount → Client ID |
| `SHOPIFY_API_SECRET` | Partners → Client secret |
| `SHOPIFY_APP_URL` | After first deploy: `https://condition-discount.onrender.com` |
| `DATABASE_URL` | Your MySQL URL from Step 1 |

5. Deploy. Wait until the service is **Live**.
6. Open `https://YOUR-SERVICE.onrender.com/ping` — should show `ok`.

On start, Render runs `prisma migrate deploy` and creates the `Session` table in MySQL.

---

## Step 3 — Point Shopify at the permanent URL

1. Edit [`shopify.app.production.toml`](../shopify.app.production.toml):
   - Replace every `YOUR_APP_HOST` with your Render host.
2. Run:

```powershell
npx shopify app config use shopify.app.production.toml
npx shopify app deploy --allow-updates --message "Production URLs for multi-store"
```

3. In **Partners dashboard** → App setup, confirm:
   - App URL = `https://YOUR-SERVICE.onrender.com`
   - Allowed redirection URLs include `/auth/callback` etc.
   - **Not** any `trycloudflare.com` URL

4. On Render, set `SHOPIFY_APP_URL=https://YOUR-SERVICE.onrender.com` and **redeploy** if needed.

---

## Step 4 — Install on store 1 and store 2

1. Partners → your app → **Distribution** → **Custom distribution** (or install link).
2. Open the install link on **store A** → Install.
3. Open the same install link on **store B** → Install.

Both stores use the **same** hosted app. Sessions are stored in MySQL by shop domain — they work at the same time.

---

## Step 5 — Local `.env` (laptop)

```env
DATABASE_URL="mysql://root:PASSWORD@127.0.0.1:3306/condition_discount"
```

Create the local database, then:

```powershell
npx shopify app config use shopify.app.toml
npm run setup
npm run dev
```

Use local only for coding. Merchants should use the **Render** URL, not the tunnel.

---

## Migration / Node scripts (no local path)

```env
SHOPIFY_DISCOUNT_MIGRATION_ENABLED=true
SHOPIFY_DISCOUNT_MIGRATION_FUNCTION_HANDLE=discount-migration
SHOPIFY_DISCOUNT_MIGRATION_FUNCTION_ID=<function-id>
SHOPIFY_SHOP=some-store.myshopify.com
SHOPIFY_DISCOUNT_MIGRATION_ACCESS_TOKEN=<offline-or-admin-token>

# Do NOT set SHOPIFY_DISCOUNT_APP_PATH
```

---

## Checklist

- [ ] MySQL database created  
- [ ] `DATABASE_URL` set (local + Render)  
- [ ] Render service live + `/ping` ok  
- [ ] `SHOPIFY_APP_URL` = Render URL  
- [ ] Partners App URL = Render URL (no Cloudflare)  
- [ ] `shopify app deploy` with production config  
- [ ] App installed on each store  

---

## FAQ

**Still see trycloudflare.com?**  
Partners URL was not updated. Re-run Step 3 and re-open the install link.

**Free Render sleeps?**  
Free web services sleep after idle; first open can take ~30s.

**Functions vs app UI?**  
Functions (cart discounts) already run on Shopify. Hosting + MySQL is for the **admin app** and OAuth sessions per store.
