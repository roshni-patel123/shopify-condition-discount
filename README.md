# Condition Discount

Shopify app for multi-condition discounts — products, orders, free shipping, and Buy X Get Y — powered by Shopify Functions.

One app install works on any store. Secrets and shop sessions stay in your environment / database, not in this repo.

---

## What it does

From the app home you can create discount codes or automatic discounts and stack rules like:

- Include / exclude products and collections  
- Vendors  
- Specific customers or tags  
- Min / max subtotal and quantity  
- Usage limits and dates  
- For free shipping: all countries or selected countries  

Only the rules you set are checked. They’re saved on the discount metafield (`migration.rules`) and evaluated at checkout by the Function extensions.

If you change collections on a discount, use **Sync collection rules** on the app home so product membership stays up to date.

---

## Project structure

```text
├── app/                    # Embedded admin (React Router)
├── extensions/
│   ├── discount/           # Settings UI on the discount page
│   ├── discount-migration/ # Function (cart + shipping)
│   └── migration-discount/ # Function (same rule model)
├── prisma/                 # OAuth sessions (per shop)
├── docs/                   # Extra notes
├── .env.example
├── shopify.app.toml
└── package.json
```

---

## Requirements

- Node.js `>= 20.19 < 22` or `>= 22.12`
- npm
- Shopify CLI  
- A Partner account and a store you can install apps on

```bash
node -v
npm install -g @shopify/cli
```

---

## Get it running

### 1. Clone and install

```bash
git clone <your-repo-url>
cd discount-app   # or whatever you named the folder
npm install
```

### 2. Env file

```bash
cp .env.example .env
```

For local work, `shopify app dev` usually fills in the Shopify keys and tunnel URL. For production you’ll set them yourself on the host.

| Variable | Notes |
|---|---|
| `SHOPIFY_API_KEY` | Public key from Partners |
| `SHOPIFY_API_SECRET` | Keep this private |
| `SCOPES` | Same list as in `shopify.app.toml` |
| `SHOPIFY_APP_URL` | HTTPS URL of the app |
| `DATABASE_URL` | Needed when you move off SQLite (see below) |

Scopes used by this app:

```text
read_products,write_products,read_customers,read_discounts,write_discounts,write_metaobjects,write_metaobject_definitions
```

Don’t commit `.env`.

### 3. Database

We use Prisma only for **sessions** (access tokens per shop). Discount data lives in Shopify.

**Local (default) — SQLite**

`prisma/schema.prisma` uses `DATABASE_URL`. For local SQLite put this in `.env`:

```env
DATABASE_URL="file:./dev.sqlite"
```

Then:

```bash
npm run setup
```

That runs `prisma generate` and `prisma migrate deploy`. You’ll get `prisma/dev.sqlite` — it’s gitignored on purpose (tokens live there).

Useful extras:

```bash
npx prisma studio          # peek at sessions
npx prisma migrate reset   # wipe local DB and re-migrate
```

**Production — PostgreSQL (recommended)**

1. Create a Postgres database.  
2. In `prisma/schema.prisma`, switch the datasource to something like:

```prisma
datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}
```

3. Set:

```env
DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DB_NAME?sslmode=require"
```

4. Run:

```bash
npm run setup
```

If Prisma wants a new migration after the provider change:

```bash
npx prisma migrate dev --name use_postgresql
```

Each store that installs the app gets its own session row. That’s how one deployment serves many shops.

### 4. Link your Partner app

```bash
npm run config:link
```

Use your own Partner app so the API keys are yours.

### 5. Dev against any store

```bash
npm run setup
npm run dev -- --store=your-store.myshopify.com
```

Install when the CLI asks, then open the app from **Apps** in that store. To try another store, stop and run again with a different `--store=`.

### 6. Deploy the Functions

Checkout discounts won’t work until extensions are deployed:

```bash
npm run deploy
```

After that, open a discount and hit Save once if something looks stale.

---

## Production

**Multi-store / no local tunnel:** follow [docs/PUBLISH.md](docs/PUBLISH.md)
(host on Render, point Partners URLs away from `trycloudflare.com`, install on each store).

Rough checklist:

1. Host the Node app somewhere (Fly, Render, Cloud Run, etc.).  
2. Use Postgres and set `DATABASE_URL`.  
3. Set `NODE_ENV=production`, `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`, `SCOPES`, `SHOPIFY_APP_URL`.  
4. Point the Partner app URL / redirect URLs at that host.  
5. On the server: `npm run setup && npm run build && npm run start`  
6. From your machine (or CI): `npm run deploy`  
7. Install on stores via custom distribution or the App Store.

Shopify’s own hosting notes: https://shopify.dev/docs/apps/launch/deployment

### Docker

There’s a `Dockerfile` if you want it:

```bash
docker build -t condition-discount .
docker run -p 3000:3000 \
  -e NODE_ENV=production \
  -e SHOPIFY_API_KEY=... \
  -e SHOPIFY_API_SECRET=... \
  -e SCOPES=... \
  -e SHOPIFY_APP_URL=https://your-domain.com \
  -e DATABASE_URL=postgresql://... \
  condition-discount
```

`docker-start` migrates then starts the server. Prefer Postgres in Docker; if you stick with SQLite, mount a volume for the DB file.

---

## Scripts

| Command | What it does |
|---|---|
| `npm run setup` | Prisma generate + migrate |
| `npm run dev` | Local app + tunnel |
| `npm run build` / `npm run start` | Production web build / serve |
| `npm run deploy` | Push Functions + UI extensions |
| `npm run config:link` | Link Partners app |
| `npm run env` | Shopify env helpers |
| `npm run docker-start` | Migrate then start (Docker) |

---

## Don’t commit these

- `.env` — secrets  
- `prisma/*.sqlite` — shop tokens  
- `.shopify/` — CLI junk / store URL / logs  
- `query.js` — old debug script, can print tokens  

`.gitignore` already covers this. `.env.example` is fine to keep in the repo.

---

## If something breaks

| Symptom | Try this |
|---|---|
| `Session` table missing | `npm run setup` |
| App feels stuck / blank | Make sure you’re not hammering collection sync on every load; use the Sync button when you need it |
| Wrong store | Pass the right `--store=` |
| Scope errors | Match Partners scopes to `shopify.app.toml`, reinstall |
| Discount not applying | `npm run deploy`, then Save the discount |
| Prisma engine weirdness on Windows | `PRISMA_CLIENT_ENGINE_TYPE=binary` |

---

## More docs

- [docs/ABOUT.md](docs/ABOUT.md)  
- [docs/SETUP.md](docs/SETUP.md)  

## Links

- https://shopify.dev/docs/apps/getting-started  
- https://shopify.dev/docs/api/functions  
- https://shopify.dev/docs/api/shopify-app-react-router  
- https://www.prisma.io/docs  
- https://shopify.dev/docs/apps/tools/cli
