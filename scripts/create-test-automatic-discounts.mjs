/**
 * Create N automatic app discounts in BATCHES (bulk API + loop).
 * Uses Shopify CLI auth — no .env required.
 *
 * Saves created IDs to scripts/test-automatic-discount-ids.json
 *
 * Usage:
 *   node scripts/create-test-automatic-discounts.mjs
 *   node scripts/create-test-automatic-discounts.mjs 300
 *   node scripts/create-test-automatic-discounts.mjs 300 bigcommerce-migration-module-test-1.myshopify.com
 *   node scripts/create-test-automatic-discounts.mjs 300 bigcommerce-migration-module-test-1.myshopify.com 50
 *
 * Args: [count=300] [store] [batchSize=50]
 *
 * Note: Shopify hard-limits ACTIVE automatic app discounts to 25 (MAX_APP_DISCOUNTS).
 * This script still loops all 300 in batches so you can observe where the limit stops.
 */
import { spawn } from "node:child_process";
import { writeFile, readFile, mkdir } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";

const __dirname = dirname(fileURLToPath(import.meta.url));
const IDS_FILE = join(__dirname, "test-automatic-discount-ids.json");
const ROOT = join(__dirname, "..");
const WORK_DIR = join(tmpdir(), `discount-batch-${randomUUID()}`);
const RUN_TAG = new Date()
  .toISOString()
  .replace(/[-:TZ.]/g, "")
  .slice(0, 14);

const COUNT = Math.max(1, Number(process.argv[2] || 300));
const STORE =
  process.argv[3] || "bigcommerce-migration-module-test-1.myshopify.com";
const BATCH_SIZE = Math.max(1, Number(process.argv[4] || 50));

const CREATE_MUTATION = `mutation CreateAuto($automaticAppDiscount: DiscountAutomaticAppInput!) {
  discountAutomaticAppCreate(automaticAppDiscount: $automaticAppDiscount) {
    automaticAppDiscount { discountId }
    userErrors { field message code }
  }
}`;

function buildRules(index) {
  return {
    offerType: "product",
    discountType: "percentage",
    value: 1,
    buyQuantity: 1,
    getQuantity: 1,
    includeCollectionIds: [],
    excludeCollectionIds: [],
    conditions: {
      includeProducts: [],
      excludeProducts: [],
      includeCollections: [],
      excludeCollections: [],
      includeCollectionProductIds: [],
      excludeCollectionProductIds: [],
      vendors: [],
      excludeVendors: [],
      customerTags: [],
      includeCustomers: [],
      countryEligibility: "all",
      includeCountries: [],
      minimumSubtotal: 0,
      maximumSubtotal: 0,
      minimumQuantity: 0,
      maximumQuantity: 0,
      usageLimitPerCoupon: 0,
      usageLimitPerUser: 0,
      startDate: "",
      endDate: "",
      testBatch: "auto-limit-check",
      testIndex: index,
      runTag: RUN_TAG,
    },
  };
}

function runCli(args) {
  return new Promise((resolve, reject) => {
    const child = spawn("npx", ["shopify", ...args], {
      cwd: ROOT,
      shell: true,
      env: process.env,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => {
      stdout += d.toString();
    });
    child.stderr.on("data", (d) => {
      stderr += d.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

async function executeGraphql(query, variables, label) {
  await mkdir(WORK_DIR, { recursive: true });
  const queryFile = join(WORK_DIR, `${label}-query.graphql`);
  const varFile = join(WORK_DIR, `${label}-vars.json`);
  const outFile = join(WORK_DIR, `${label}-out.json`);
  await writeFile(queryFile, query, "utf8");
  await writeFile(varFile, JSON.stringify(variables ?? {}), "utf8");

  const { code, stdout, stderr } = await runCli([
    "app",
    "execute",
    "--store",
    STORE,
    "--query-file",
    queryFile,
    "--variable-file",
    varFile,
    "--output-file",
    outFile,
  ]);

  if (code !== 0) {
    throw new Error((stderr || stdout || "CLI failed").slice(0, 500));
  }
  return JSON.parse(await readFile(outFile, "utf8"));
}

async function bulkCreateBatch(batchIndex, items, functionId) {
  await mkdir(WORK_DIR, { recursive: true });

  const queryFile = join(WORK_DIR, "create-auto.graphql");
  const varFile = join(WORK_DIR, `batch-${batchIndex}.jsonl`);
  const outFile = join(WORK_DIR, `batch-${batchIndex}-results.jsonl`);

  await writeFile(queryFile, CREATE_MUTATION, "utf8");

  const lines = items.map(({ index, title }) =>
    JSON.stringify({
      automaticAppDiscount: {
        title,
        functionId,
        startsAt: new Date().toISOString(),
        discountClasses: ["PRODUCT"],
        context: { all: "ALL" },
        metafields: [
          {
            namespace: "migration",
            key: "rules",
            type: "json",
            value: JSON.stringify(buildRules(index)),
          },
        ],
      },
    }),
  );
  await writeFile(varFile, lines.join("\n"), "utf8");

  const { code, stdout, stderr } = await runCli([
    "app",
    "bulk",
    "execute",
    "--store",
    STORE,
    "--query-file",
    queryFile,
    "--variable-file",
    varFile,
    "--watch",
    "--output-file",
    outFile,
  ]);

  // CLI may exit 0 with warnings when some rows have userErrors
  let raw = "";
  try {
    raw = await readFile(outFile, "utf8");
  } catch {
    throw new Error(
      `Batch ${batchIndex} failed (${code}): ${(stderr || stdout || "").slice(0, 500)}`,
    );
  }

  const results = raw
    .trim()
    .split(/\n+/)
    .filter(Boolean)
    .map((line) => JSON.parse(line));

  return { results, items, cliCode: code, stderr, stdout };
}

async function saveIds(shop, createdCoupons) {
  if (!createdCoupons.length) return;
  let existing = { coupons: [] };
  try {
    existing = JSON.parse(await readFile(IDS_FILE, "utf8"));
  } catch {
    // first save
  }
  const byId = new Map(
    [...(existing.coupons || []), ...createdCoupons].map((c) => [c.id, c]),
  );
  const coupons = [...byId.values()].sort((a, b) =>
    String(a.title).localeCompare(String(b.title)),
  );
  const payload = {
    shop,
    savedAt: new Date().toISOString(),
    note: "Test automatic discounts. Delete with: node scripts/delete-test-automatic-discounts.mjs",
    count: coupons.length,
    coupons,
    ids: coupons.map((c) => c.id),
  };
  await writeFile(IDS_FILE, JSON.stringify(payload, null, 2), "utf8");
  console.log(`Saved ${createdCoupons.length} new IDs -> ${IDS_FILE}`);
}

function summarizeBatch(batchIndex, items, results) {
  let created = 0;
  let failed = 0;
  let hitLimit = false;
  const createdCoupons = [];
  const failures = [];

  for (let i = 0; i < results.length; i += 1) {
    const row = results[i];
    const item = items[i] || items[row.__lineNumber] || { index: i + 1, title: "?" };
    // Shopify bulk results may include __lineNumber (0-based) matching JSONL line
    const lineNo =
      typeof row.__lineNumber === "number" ? row.__lineNumber : i;
    const matched = items[lineNo] || item;
    const data =
      row.data?.discountAutomaticAppCreate || row.discountAutomaticAppCreate;
    const userErrors = data?.userErrors || [];
    const discountId = data?.automaticAppDiscount?.discountId;

    if (discountId && userErrors.length === 0) {
      created += 1;
      createdCoupons.push({
        id: discountId,
        discountId,
        title: matched.title,
        status: "ACTIVE",
        numericId: String(discountId).split("/").pop(),
      });
    } else {
      failed += 1;
      const msg = userErrors.length
        ? userErrors
            .map((e) => `${e.code || "ERROR"}: ${e.message}`)
            .join(" | ")
        : JSON.stringify(row).slice(0, 200);
      failures.push({ index: matched.index, title: matched.title, message: msg });
      if (/MAX_APP_DISCOUNTS|limit of \d+ automatic/i.test(msg)) {
        hitLimit = true;
      }
    }
  }

  console.log(
    `Batch ${batchIndex}: created ${created}, failed ${failed} (of ${items.length})`,
  );
  if (failures.length) {
    console.log(`  Sample fail: ${failures[0].title} -> ${failures[0].message}`);
  }

  return { created, failed, hitLimit, createdCoupons, failures };
}

async function main() {
  const totalBatches = Math.ceil(COUNT / BATCH_SIZE);

  console.log(`Store:      ${STORE}`);
  console.log(`Requested:  ${COUNT}`);
  console.log(`Batch size: ${BATCH_SIZE}`);
  console.log(`Batches:    ${totalBatches}`);
  console.log(`Run tag:    ${RUN_TAG} (used in titles for uniqueness)`);
  console.log(`Mode:       bulk execute loop\n`);

  const functionsData = await executeGraphql(
    `query {
      shopifyFunctions(first: 25) {
        nodes { id title apiType }
      }
    }`,
    {},
    "functions",
  );

  const functions = functionsData?.shopifyFunctions?.nodes || [];
  const discountFunction =
    functions.find((f) =>
      String(f.apiType || "")
        .toLowerCase()
        .includes("discount"),
    ) || functions[0];

  if (!discountFunction?.id) {
    throw new Error("No Shopify Function found. Deploy the app functions first.");
  }

  console.log(
    `Using function: ${discountFunction.title} (${discountFunction.id})\n`,
  );

  let created = 0;
  let failed = 0;
  const allCreated = [];
  const allFailures = [];

  // Loop over batches
  for (let batch = 0; batch < totalBatches; batch += 1) {
    const start = batch * BATCH_SIZE + 1;
    const end = Math.min((batch + 1) * BATCH_SIZE, COUNT);
    const items = [];

    for (let i = start; i <= end; i += 1) {
      items.push({
        index: i,
        // Unique titles so re-runs don't collide with older TEST AUTO LIMIT 001...
        title: `TEST AUTO ${RUN_TAG} ${String(i).padStart(3, "0")}`,
      });
    }

    console.log(
      `\n--- Batch ${batch + 1}/${totalBatches}: indexes ${start}-${end} (${items.length}) ---`,
    );

    const { results } = await bulkCreateBatch(
      batch + 1,
      items,
      discountFunction.id,
    );

    const summary = summarizeBatch(batch + 1, items, results);
    created += summary.created;
    failed += summary.failed;
    allCreated.push(...summary.createdCoupons);
    allFailures.push(...summary.failures);

    // Persist after each batch so IDs are not lost if we stop early
    await saveIds(STORE, summary.createdCoupons);

    if (summary.hitLimit) {
      console.log(
        "\nStopped early: MAX_APP_DISCOUNTS (Shopify automatic app discount limit = 25).",
      );
      break;
    }
  }

  console.log("\n========== SUMMARY ==========");
  console.log(`Requested: ${COUNT}`);
  console.log(`Created:   ${created}`);
  console.log(`Failed:    ${failed}`);
  console.log(`IDs file:  ${IDS_FILE}`);
  if (allFailures.length) {
    console.log("\nFirst failures:");
    for (const f of allFailures.slice(0, 5)) {
      console.log(`- #${f.index} ${f.title}: ${f.message}`);
    }
  }
  console.log("=============================\n");
}

main().catch((error) => {
  console.error("Script failed:", error?.message || error);
  process.exitCode = 1;
});
