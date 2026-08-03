# Publish Condition Discount (no `npm run dev`, multiple stores)

## Why the app broke

Admin still pointed at a **Cloudflare tunnel** (`*.trycloudflare.com`).
That URL only works while `npm run dev` is running on your PC.
Functions were already deployed; the **embedded app UI** still needs a permanent host.

## Goal

| Goal | How |
|------|-----|
| Open app without `npm run dev` | Host Node app on Render (permanent HTTPS URL) |
| Use on many stores at once | One app URL + Postgres sessions (one row per shop) |
| Cart discounts | Already published via `shopify app deploy` |

---

## Step 1 — Host the app (Render)

1. Push this project to **GitHub**.
2. Open [render.com](https://render.com) → **New** → **Blueprint**.
3. Select the repo (uses `render.yaml`).
4. Fill secrets when asked:

| Env var | Where to get it |
|---------|-----------------|
| `SHOPIFY_API_KEY` | Partners → Apps → Condition Discount → Client ID |
| `SHOPIFY_API_SECRET` | Partners → Client secret |
| `SHOPIFY_APP_URL` | After first deploy: `https://condition-discount.onrender.com` (your real URL) |

5. Deploy. Wait until the service is **Live**.
6. Open `https://YOUR-SERVICE.onrender.com/ping` — should show `ok`.

---

## Step 2 — Point Shopify at the permanent URL

1. Edit [`shopify.app.production.toml`](../shopify.app.production.toml):
   - Replace every `YOUR_APP_HOST` with your Render host  
     (example: `condition-discount.onrender.com` — no `https://` in the placeholder, full URLs already include it).
2. In the project folder run:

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

## Step 3 — Install on store 1 and store 2

1. Partners → your app → **Distribution** → **Custom distribution** (or install link).
2. Open the install link on **store A** → Install.
3. Open the same install link on **store B** → Install.

Both stores use the **same** hosted app. Sessions are stored in Postgres by shop domain — they work at the same time.

---

## Step 4 — Local `.env` (so your laptop still works)

```env
DATABASE_URL="file:./dev.sqlite"
```

Then:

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

- [ ] Render service live + `/ping` ok  
- [ ] `SHOPIFY_APP_URL` = Render URL  
- [ ] Partners App URL = Render URL (no Cloudflare)  
- [ ] `shopify app deploy` with production config  
- [ ] App installed on each store  
- [ ] Open **Apps → Condition Discount** on store 2 without `npm run dev`

---

## FAQ

**Still see trycloudflare.com?**  
Partners URL was not updated, or a store still has an old “dev preview”. Re-open install link from Partners after Step 2.

**Free Render sleeps?**  
Free web services sleep after idle; first open can take ~30s. Upgrade plan if you need always-on.

**Functions vs app UI?**  
Functions (cart discounts) already run on Shopify. Hosting is for the **admin app screen** and OAuth for each store.
