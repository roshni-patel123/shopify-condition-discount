/**
 * Single-hit bulk create API for automatic child offers.
 *
 * POST /app/api/bulk-create
 * Body (JSON or form):
 *   count      — number of offers (default 1000, max 2000)
 *   startIndex — incrementor start (default 1)
 *   delayMs    — pause between Shopify writes (default 200)
 *
 * Creates all requested children in one request via batched parent packing
 * (few metafield writes), with incrementor + random values per child.
 */
import { authenticate } from "../models/shopify.server";
import {
  appendChildrenBatch,
  buildBulkTestChild,
  PARENT_KIND,
} from "../models/discounts/parentEngine.server";

const MAX_COUNT = 2000;

function json(data, status = 200) {
  return Response.json(data, { status });
}

export const loader = async ({ request }) => {
  await authenticate.admin(request);
  return json({
    ok: true,
    endpoint: "/app/api/bulk-create",
    method: "POST",
    body: {
      count: 1000,
      startIndex: 1,
      delayMs: 200,
    },
    note: "Creates up to 1000+ child offers on max 2 Catalog parents using rules/rules_2… chunks.",
  });
};

export const action = async ({ request }) => {
  const { admin } = await authenticate.admin(request);

  if (request.method !== "POST") {
    return json({ error: "POST required" }, 405);
  }

  let count = 1000;
  let startIndex = 1;
  let delayMs = 200;

  const contentType = request.headers.get("content-type") || "";
  try {
    if (contentType.includes("application/json")) {
      const body = await request.json();
      count = Number(body.count ?? count);
      startIndex = Number(body.startIndex ?? startIndex);
      delayMs = Number(body.delayMs ?? delayMs);
    } else {
      const form = await request.formData();
      count = Number(form.get("count") ?? count);
      startIndex = Number(form.get("startIndex") ?? startIndex);
      delayMs = Number(form.get("delayMs") ?? delayMs);
    }
  } catch {
    return json({ error: "Invalid request body" }, 400);
  }

  count = Math.max(1, Math.min(MAX_COUNT, Math.floor(count) || 1));
  startIndex = Math.max(1, Math.floor(startIndex) || 1);
  delayMs = Math.max(0, Math.min(2000, Math.floor(delayMs) || 0));

  const runTag = new Date()
    .toISOString()
    .replace(/[-:TZ.]/g, "")
    .slice(0, 14);

  const functionsResponse = await admin.graphql(
    `#graphql
    query BulkCreateFunctions {
      shopifyFunctions(first: 25) {
        nodes { id title apiType }
      }
    }
    `,
  );
  const functionsJson = await functionsResponse.json();
  const nodes = functionsJson?.data?.shopifyFunctions?.nodes || [];
  const discountFunction =
    nodes.find((n) => /migration-discount|discount-migration/i.test(n.title)) ||
    nodes.find((n) => /discount/i.test(n.apiType || "")) ||
    nodes[0];

  if (!discountFunction?.id) {
    return json(
      { error: "No Shopify Function found. Deploy app functions first." },
      500,
    );
  }

  const children = [];
  for (let i = 0; i < count; i += 1) {
    children.push(buildBulkTestChild(startIndex + i, runTag));
  }

  try {
    const result = await appendChildrenBatch(
      admin,
      discountFunction.id,
      PARENT_KIND.CATALOG,
      children,
      // May create Catalog + Catalog 2 only (hard-capped); packs rules…rules_8 chunks
      { delayMs, allowCreateParent: true },
    );

    return json({
      success: true,
      message: `Created ${result.created.length} of ${count} automatic discounts in one request.`,
      runTag,
      requested: count,
      startIndex,
      created: result.created.length,
      failed: result.failed.length,
      parents: result.parents,
      sample: result.created.slice(0, 5).map((c) => ({
        title: c.title,
        parentTitle: c.parentTitle,
        listId: `child:${c.parentId}:${c.childId}`,
      })),
      failures: result.failed.slice(0, 10).map((f) => ({
        title: f.child?.title,
        message: f.message,
      })),
    });
  } catch (error) {
    const msg = error?.message || String(error);
    if (/MAX_APP_DISCOUNTS|Limit of 25 automatic/i.test(msg)) {
      return json(
        {
          error:
            "Shopify allows max 25 active automatic parent shells. Deactivate unused automatic discounts, then retry.",
        },
        409,
      );
    }
    return json({ error: msg }, 500);
  }
};
