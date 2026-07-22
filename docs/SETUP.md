# Setup guide

Step-by-step setup for any Shopify store. The root [README.md](../README.md) has the fuller version (database, Docker, production).

---

## 1. Prerequisites

| Requirement | Notes |
|---|---|
| Node.js | `>= 20.19 < 22` or `>= 22.12` |
| npm | Comes with Node |
| Shopify Partner account | [partners.shopify.com](https://partners.shopify.com) |
| Development store | Or a store you can install custom apps on |
| Shopify CLI | [Install CLI](https://shopify.dev/docs/apps/tools/cli/getting-started) |

---

## 2. Clone and install

```bash
git clone <your-repo-url>
cd discount-app
npm install
```

---

## 3. Database

Sessions (OAuth tokens per shop) are stored with **Prisma**.

### Local — SQLite (default)

```bash
npm run setup
# prisma generate && prisma migrate deploy
```

Creates `prisma/dev.sqlite` (gitignored — contains access tokens).

### Production — PostgreSQL

1. Set `DATABASE_URL` in the host environment.
2. Change `prisma/schema.prisma` datasource to `postgresql` + `env("DATABASE_URL")`.
3. Run `npm run setup` (or `npx prisma migrate deploy`).

Full details: [README → Database setup](../README.md#3-database-setup)

---

## 4. Environment

```bash
cp .env.example .env
```

Fill `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`, `SCOPES`, `SHOPIFY_APP_URL` for production.  
Local `shopify app dev` often injects these automatically.

**Never commit `.env`.**

---

## 5. Connect your Partner app

```bash
npm run config:link
```

---

## 6. Run on any store

```bash
npm run setup
npm run dev -- --store=your-store.myshopify.com
```

Install when prompted, then open the app from **Apps** in admin.

---

## 7. Deploy extensions

```bash
npm run deploy
```

---

## 8. Production checklist

1. Host app + PostgreSQL  
2. Set env secrets (`SHOPIFY_*`, `SCOPES`, `DATABASE_URL`, `NODE_ENV=production`)  
3. Update Partners URLs  
4. `npm run setup` && `npm run build` && `npm run start`  
5. `npm run deploy`  
6. Install on merchant stores (custom distribution or App Store)

---

## Troubleshooting

| Issue | Fix |
|---|---|
| `Session` table missing | `npm run setup` |
| Wrong store | `--store=other-store.myshopify.com` |
| Function not applying | `npm run deploy`, then Save the discount |

More: [ABOUT.md](./ABOUT.md) · [README.md](../README.md)
