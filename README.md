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
├── prisma/                 # MySQL sessions (schema + migrations)
│   ├── schema.prisma
│   └── migrations/         # Creates Session table
├── docs/                   # Extra notes (incl. PUBLISH.md)
├── .env.example
├── shopify.app.toml
└── package.json
```

---

## Requirements

- Node.js `>= 20.19 < 22` or `>= 22.12`
- npm
- **MySQL** 8+ (local: XAMPP / MySQL Workbench / Docker, or a cloud MySQL)
- Shopify CLI  
- A Partner account and a store you can install apps on

```bash
node -v
npm install -g @shopify/cli
```

---

## Get it running (GitHub / fresh clone)

### 1. Clone and install

```bash
git clone <your-repo-url>
cd discount-app   # or whatever you named the folder
npm install
```

### 2. Env file

```bash
# Windows (PowerShell)
Copy-Item .env.example .env

# macOS / Linux
cp .env.example .env
```

For local work, `shopify app dev` usually fills in the Shopify keys and tunnel URL. For production you’ll set them yourself on the host.

| Variable | Notes |
|---|---|
| `SHOPIFY_API_KEY` | Public key from Partners |
| `SHOPIFY_API_SECRET` | Keep this private |
| `SCOPES` | Same list as in `shopify.app.toml` |
| `SHOPIFY_APP_URL` | HTTPS URL of the app |
| `DATABASE_URL` | MySQL connection string (see Database setup) |

Scopes used by this app:

```text
read_products,write_products,read_customers,read_discounts,write_discounts,write_metaobjects,write_metaobject_definitions
```

Don’t commit `.env`.

### 3. Database setup (MySQL)

Prisma stores **OAuth sessions only** (one row per installed shop). Discount rules live in Shopify metafields, not in MySQL.

Multi-store works because each shop has its own `Session` row in the same database.

#### 3.1 Create the database (SQL)

Open MySQL (Workbench, phpMyAdmin, CLI, or cloud console) and run:

```sql
-- Create database
CREATE DATABASE IF NOT EXISTS `condition_discount`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

-- Optional: dedicated user (recommended for production)
-- CREATE USER IF NOT EXISTS 'discount_app'@'%' IDENTIFIED BY 'YOUR_STRONG_PASSWORD';
-- GRANT ALL PRIVILEGES ON `condition_discount`.* TO 'discount_app'@'%';
-- FLUSH PRIVILEGES;

USE `condition_discount`;
```

CLI example:

```bash
mysql -u root -p -e "CREATE DATABASE IF NOT EXISTS condition_discount CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
```

#### 3.2 Set `DATABASE_URL` in `.env`

```env
# Local (XAMPP / no password)
DATABASE_URL="mysql://root@127.0.0.1:3306/condition_discount"

# Local with password
DATABASE_URL="mysql://root:YOUR_PASSWORD@127.0.0.1:3306/condition_discount"

# Named user
DATABASE_URL="mysql://discount_app:YOUR_STRONG_PASSWORD@127.0.0.1:3306/condition_discount"

# Cloud / production (host + optional SSL)
# DATABASE_URL="mysql://USER:PASSWORD@HOST:3306/condition_discount"
# DATABASE_URL="mysql://USER:PASSWORD@HOST:3306/condition_discount?sslaccept=strict"
```

Format: `mysql://USER:PASSWORD@HOST:PORT/DATABASE_NAME`

#### 3.3 Create tables (recommended — Prisma migrate)

From the project root:

```bash
npm run setup
```

That runs:

```bash
npx prisma generate
npx prisma migrate deploy
```

This applies [`prisma/migrations/20260803173000_init_mysql_session`](prisma/migrations/20260803173000_init_mysql_session/migration.sql) and creates:

- `Session` — shop OAuth tokens  
- `_prisma_migrations` — Prisma migration history  

If the DB already had tables and you get **P3005** (schema not empty), baseline once:

```bash
npx prisma migrate resolve --applied 20260803173000_init_mysql_session
npx prisma migrate status
```

#### 3.4 Create `Session` table manually (optional SQL)

Use this only if you cannot run Prisma migrate. Prefer `npm run setup` above.

```sql
USE `condition_discount`;

CREATE TABLE IF NOT EXISTS `Session` (
  `id` VARCHAR(191) NOT NULL,
  `shop` VARCHAR(191) NOT NULL,
  `state` VARCHAR(191) NOT NULL,
  `isOnline` BOOLEAN NOT NULL DEFAULT false,
  `scope` TEXT NULL,
  `expires` DATETIME(3) NULL,
  `accessToken` TEXT NOT NULL,
  `userId` BIGINT NULL,
  `firstName` VARCHAR(191) NULL,
  `lastName` VARCHAR(191) NULL,
  `email` VARCHAR(191) NULL,
  `accountOwner` BOOLEAN NOT NULL DEFAULT false,
  `locale` VARCHAR(191) NULL,
  `collaborator` BOOLEAN NULL DEFAULT false,
  `emailVerified` BOOLEAN NULL DEFAULT false,
  `refreshToken` TEXT NULL,
  `refreshTokenExpires` DATETIME(3) NULL,
  INDEX `Session_shop_idx` (`shop`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

If you create the table by hand, still run Prisma generate and mark the migration applied:

```bash
npx prisma generate
npx prisma migrate resolve --applied 20260803173000_init_mysql_session
```

#### 3.5 Useful commands & checks

```bash
npx prisma migrate status   # confirm DB is up to date
npx prisma studio           # browse Session rows in the browser
npx prisma migrate reset    # wipe local DB and re-apply migrations (destroys data)
```

Verify in MySQL:

```sql
USE `condition_discount`;

SHOW TABLES;
-- Expect: Session, _prisma_migrations

DESCRIBE `Session`;

SELECT `id`, `shop`, `isOnline`, `scope`
FROM `Session`
ORDER BY `shop`;
```

After installing the app on two stores you should see two rows, for example:

```text
offline_store-a.myshopify.com | store-a.myshopify.com
offline_store-b.myshopify.com | store-b.myshopify.com
```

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

Install when the CLI asks, then open the app from **Apps** in that store. With MySQL sessions + a live App URL (tunnel or host), you can install and use **multiple stores at the same time** — each shop gets its own `Session` row.

### 6. Deploy the Functions

Checkout discounts won’t work until extensions are deployed:

```bash
npm run deploy
```

After that, open a discount and hit Save once if something looks stale.

---

## Production

**Multi-store / no local tunnel:** follow [docs/PUBLISH.md](docs/PUBLISH.md)
(host on Render, MySQL for sessions, point Partners URLs away from `trycloudflare.com`, install on each store).

Rough checklist:

1. Host the Node app somewhere (Fly, Render, Cloud Run, etc.).  
2. Use **MySQL** and set `DATABASE_URL`.  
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
  -e DATABASE_URL=mysql://USER:PASSWORD@HOST:3306/DB_NAME \
  condition-discount
```

`docker-start` runs migrations then starts the server. Point `DATABASE_URL` at MySQL (reachable from the container).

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
- `.shopify/` — CLI junk / store URL / logs  

`.gitignore` already covers this. `.env.example` is fine to keep in the repo.

---

## If something breaks

| Symptom | Try this |
|---|---|
| `Session` table missing | `npm run setup` (or run the SQL in Database setup) |
| P3005 schema not empty | `npx prisma migrate resolve --applied 20260803173000_init_mysql_session` |
| App opens example.com | Set Partners App URL to your tunnel/host (not example.com) |
| Second store missing in DB | Finish Install/OAuth on that store while app URL is reachable |
| App feels stuck / blank | Make sure you’re not hammering collection sync on every load; use the Sync button when you need it |
| Wrong store | Pass the right `--store=` |
| Scope errors | Match Partners scopes to `shopify.app.toml`, reinstall |
| Discount not applying | `npm run deploy`, then Save the discount |
| Prisma engine weirdness on Windows | `PRISMA_CLIENT_ENGINE_TYPE=binary` |

---

## More docs

- [docs/ABOUT.md](docs/ABOUT.md)  
- [docs/SETUP.md](docs/SETUP.md)  
- [docs/PUBLISH.md](docs/PUBLISH.md) — multi-store host (Render + MySQL)  

## Links

- https://shopify.dev/docs/apps/getting-started  
- https://shopify.dev/docs/api/functions  
- https://shopify.dev/docs/api/shopify-app-react-router  
- https://www.prisma.io/docs  
- https://shopify.dev/docs/apps/tools/cli
