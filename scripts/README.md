# Test discount scripts

## How automatic discounts work (AIOD-style, max 2 Catalog parents)

Shopify hard-limits **25 active automatic** discount *nodes* per store.

This app uses at most:

- **2 Catalog parents** (`Condition Discount — Catalog`, `Catalog 2`) for product/order offers
- **1 Shipping parent** for shipping offers

Each Catalog parent stores children across **3 metafield chunks**
(`migration.rules`, `rules_2`, `rules_3`) for the **admin list**, plus a small
**`migration.active` hot-set** (≈25 offers) that the cart Function reads.

Why: Shopify Functions have an **instruction limit**. Parsing/evaluating 500–1000
children in JS exceeds it and discounts apply as nothing. AIOD-style apps keep
the full catalog in storage and only evaluate a small set at checkout.

Lean offers pack ~180+ per chunk → **~1000+ offers on 2 parents** (admin).
Cart evaluates the priority hot-set only.

The app list shows each **child** by name. Shopify Admin shows only the
parent shell titles.

**Catalog 3+ is never created.** If both parents’ chunks are full, delete
unused child offers to free space.

## Seed 1000+ child offers (2 Catalog parents + chunks)

```powershell
# Optional: remove old test parents (including Catalog 3–24 from earlier seeds)
node scripts/delete-test-automatic-discounts.mjs

# Create 1000 lean children (packs into Catalog / Catalog 2 only)
node scripts/create-bulk-child-offers.mjs 1000
```

Args: `[count=1000] [store] [pageSize=100] [delayMs=300]`

## Single-hit create API

```http
POST /app/api/bulk-create
Content-Type: application/json

{ "count": 1000, "startIndex": 1, "delayMs": 200 }
```

Uses the same chunk packer (max 2 Catalog parents).

## Seed 30 child offers (varied conditions)

```powershell
node scripts/create-test-child-offers.mjs 30
```

## Cleanup

```powershell
node scripts/delete-test-automatic-discounts.mjs
```

Also deactivate/delete leftover **Catalog 3+** shells in Admin → Discounts
if they remain from older runs.

## Legacy one-node-per-offer limit test

```powershell
node scripts/create-test-automatic-discounts.mjs 10
```
