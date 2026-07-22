# About

## What this app does

This is an embedded Shopify admin app for **multi-condition discounts** powered by **Shopify Functions**. Merchants configure rules once; checkout evaluates them for that shop’s cart.

### Discount offer types

| Type | Description |
|---|---|
| Amount off products | Percentage or fixed amount on matching line items |
| Amount off order | Cart/order-level discount |
| Free shipping | Shipping discount with optional country targeting |
| Buy X get Y | Buy/get quantity rules |

### Conditions you can combine

Unconfigured rules are ignored. Configured rules are validated together before the discount applies:

- Include / exclude **products** and **collections**
- Include / exclude **vendors**
- **Customer** eligibility (all or specific customers) and optional customer **tags**
- **Minimum / maximum** subtotal and quantity
- **Usage** limits and start / end dates (where supported by Shopify discount APIs)
- For free shipping: **all countries** or **selected countries**

Rules are stored on the discount metafield `migration.rules` (JSON) and read by the Function at checkout.

### Project pieces

| Path | Role |
|---|---|
| `app/` | Embedded admin UI (React Router) — create & list discounts |
| `extensions/discount/` | Discount Function **settings** UI in Shopify admin |
| `extensions/discount-migration/` | Shopify Function — cart lines + delivery discounts |
| `extensions/migration-discount/` | Additional Function extension (aligned rules) |
| `prisma/` | Session storage (per-shop OAuth tokens) — **not** discount catalog data |
| `shopify.app.toml` | App config, scopes, webhooks |
| `docs/` | Setup and about documentation |

## Database

Prisma stores **sessions only** (`Session` model). Discount definitions live in Shopify.  
Local default: SQLite (`prisma/dev.sqlite`). Production: use PostgreSQL via `DATABASE_URL`.

## Multi-store model

- **One Partner app** → many merchant installs.
- Each install creates a **session** keyed by shop domain in the database.
- Discount definitions live **in that shop’s Shopify admin**, not in this repo.
- Local `shopify app dev --store=…` only targets the store you pass; production hosting serves **any** store that installs the app.

## What is never stored in GitHub

- `.env` / API secrets
- SQLite / production DB files with access tokens
- `.shopify/` CLI cache, tunnels, and store URLs
- Local debug scripts that print tokens (`query.js` is ignored)

See [SETUP.md](./SETUP.md) and the root [README.md](../README.md) to run the app on your own stores.
