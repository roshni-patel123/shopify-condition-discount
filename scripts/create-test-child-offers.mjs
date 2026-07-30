/**
 * Seed 30 automatic CHILD offers (AIOD-style parent/child) with varied conditions.
 * Uses Shopify CLI auth — no .env. Parents stay size-capped (~8KB) so cart works.
 *
 * Usage:
 *   node scripts/create-test-child-offers.mjs
 *   node scripts/create-test-child-offers.mjs 30
 *   node scripts/create-test-child-offers.mjs 30 bigcommerce-migration-module-test-1.myshopify.com
 *
 * Cleanup (deletes parent shells listed in the IDs file):
 *   node scripts/delete-test-automatic-discounts.mjs
 */
import { spawn } from "node:child_process";
import { writeFile, readFile, mkdir } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import {
  appendChildOffer,
  buildChildFromRules,
  parentKindForOfferType,
  PARENT_KIND,
} from "../app/discounts/parentEngine.server.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const IDS_FILE = join(__dirname, "test-automatic-discount-ids.json");
const WORK_DIR = join(tmpdir(), `child-offers-${randomUUID()}`);
const RUN_TAG = new Date()
  .toISOString()
  .replace(/[-:TZ.]/g, "")
  .slice(0, 14);

const COUNT = Math.max(1, Math.min(100, Number(process.argv[2] || 30)));
const STORE =
  process.argv[3] || "bigcommerce-migration-module-test-1.myshopify.com";

let gqlSeq = 0;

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
    throw new Error((stderr || stdout || "CLI failed").slice(0, 800));
  }
  return JSON.parse(await readFile(outFile, "utf8"));
}

/** Mimic Shopify admin.graphql used by parentEngine.server.js */
function createAdmin() {
  return {
    graphql: async (query, options = {}) => {
      const label = `gql-${++gqlSeq}`;
      const raw = await executeGraphql(query, options.variables, label);
      const payload =
        raw && typeof raw === "object" && "data" in raw
          ? raw
          : { data: raw };
      return {
        json: async () => payload,
      };
    },
  };
}

/**
 * 30 lean scenarios — different conditions, small metafield payloads.
 * No product-id caches / huge lists (those break Functions at ~10KB).
 */
function buildScenarios() {
  const scenarios = [
    {
      title: "TEST 01 — 5% all products",
      offerType: "product",
      discountType: "percentage",
      value: 5,
      priority: 10,
      conditions: {},
    },
    {
      title: "TEST 02 — 10% min subtotal $50",
      offerType: "product",
      discountType: "percentage",
      value: 10,
      priority: 10,
      conditions: { minimumSubtotal: 50 },
    },
    {
      title: "TEST 03 — 15% min qty 2",
      offerType: "product",
      discountType: "percentage",
      value: 15,
      priority: 10,
      conditions: { minimumQuantity: 2 },
    },
    {
      title: "TEST 04 — 20% max subtotal $500",
      offerType: "product",
      discountType: "percentage",
      value: 20,
      priority: 20,
      conditions: { maximumSubtotal: 500 },
    },
    {
      title: "TEST 05 — 8% max qty 10",
      offerType: "product",
      discountType: "percentage",
      value: 8,
      priority: 10,
      conditions: { maximumQuantity: 10 },
    },
    {
      title: "TEST 06 — 12% vendor Shopify",
      offerType: "product",
      discountType: "percentage",
      value: 12,
      priority: 15,
      conditions: { vendors: ["Shopify"] },
    },
    {
      title: "TEST 07 — 5% order min $100",
      offerType: "order",
      discountType: "percentage",
      value: 5,
      priority: 10,
      conditions: { minimumSubtotal: 100 },
    },
    {
      title: "TEST 08 — 10% order min qty 3",
      offerType: "order",
      discountType: "percentage",
      value: 10,
      priority: 10,
      conditions: { minimumQuantity: 3 },
    },
    {
      title: "TEST 09 — BXGY Buy 2 Get 1 free",
      offerType: "bxgy",
      discountType: "percentage",
      value: 100,
      buyQuantity: 2,
      getQuantity: 1,
      priority: 5,
      conditions: { minimumQuantity: 3 },
    },
    {
      title: "TEST 10 — Free shipping all",
      offerType: "shipping",
      discountType: "percentage",
      value: 100,
      priority: 10,
      conditions: { countryEligibility: "all" },
    },
    {
      title: "TEST 11 — 7% subtotal $25–$250",
      offerType: "product",
      discountType: "percentage",
      value: 7,
      priority: 10,
      conditions: { minimumSubtotal: 25, maximumSubtotal: 250 },
    },
    {
      title: "TEST 12 — 9% high priority",
      offerType: "product",
      discountType: "percentage",
      value: 9,
      priority: 1,
      conditions: {},
    },
    {
      title: "TEST 13 — 11% low priority",
      offerType: "product",
      discountType: "percentage",
      value: 11,
      priority: 90,
      conditions: {},
    },
    {
      title: "TEST 14 — $5 off order min $75",
      offerType: "order",
      discountType: "fixed_amount",
      value: 5,
      priority: 10,
      conditions: { minimumSubtotal: 75 },
    },
    {
      title: "TEST 15 — $2 off products",
      offerType: "product",
      discountType: "fixed_amount",
      value: 2,
      priority: 25,
      conditions: {},
    },
    {
      title: "TEST 16 — 25% exclude vendor TestBrand",
      offerType: "product",
      discountType: "percentage",
      value: 25,
      priority: 30,
      conditions: { excludeVendors: ["TestBrand"] },
    },
    {
      title: "TEST 17 — Free shipping US only",
      offerType: "shipping",
      discountType: "percentage",
      value: 100,
      priority: 10,
      conditions: {
        countryEligibility: "specific",
        includeCountries: ["US"],
      },
    },
    {
      title: "TEST 18 — 14% qty 2–6",
      offerType: "product",
      discountType: "percentage",
      value: 14,
      priority: 10,
      conditions: { minimumQuantity: 2, maximumQuantity: 6 },
    },
    {
      title: "TEST 19 — 18% cart $40–$200",
      offerType: "product",
      discountType: "percentage",
      value: 18,
      priority: 10,
      conditions: { minimumSubtotal: 40, maximumSubtotal: 200 },
    },
    {
      title: "TEST 20 — 15% order no mins",
      offerType: "order",
      discountType: "percentage",
      value: 15,
      priority: 40,
      conditions: {},
    },
    {
      title: "TEST 21 — BXGY Buy 3 Get 1 50% off",
      offerType: "bxgy",
      discountType: "percentage",
      value: 50,
      buyQuantity: 3,
      getQuantity: 1,
      priority: 8,
      conditions: {},
    },
    {
      title: "TEST 22 — 3% starter",
      offerType: "product",
      discountType: "percentage",
      value: 3,
      priority: 50,
      conditions: {},
    },
    {
      title: "TEST 23 — 4% min qty 1",
      offerType: "product",
      discountType: "percentage",
      value: 4,
      priority: 10,
      conditions: { minimumQuantity: 1 },
    },
    {
      title: "TEST 24 — $10 off order min $150",
      offerType: "order",
      discountType: "fixed_amount",
      value: 10,
      priority: 10,
      conditions: { minimumSubtotal: 150 },
    },
    {
      title: "TEST 25 — 30% flash priority 2",
      offerType: "product",
      discountType: "percentage",
      value: 30,
      priority: 2,
      conditions: { maximumSubtotal: 1000 },
    },
    {
      title: "TEST 26 — 50% shipping",
      offerType: "shipping",
      discountType: "percentage",
      value: 50,
      priority: 20,
      conditions: { countryEligibility: "all" },
    },
    {
      title: "TEST 27 — 5% max qty 3",
      offerType: "product",
      discountType: "percentage",
      value: 5,
      priority: 10,
      conditions: { maximumQuantity: 3 },
    },
    {
      title: "TEST 28 — 8% order min qty 5",
      offerType: "order",
      discountType: "percentage",
      value: 8,
      priority: 10,
      conditions: { minimumQuantity: 5 },
    },
    {
      title: "TEST 29 — 10% min cart $10",
      offerType: "product",
      discountType: "percentage",
      value: 10,
      priority: 10,
      conditions: { minimumSubtotal: 10 },
    },
    {
      title: "TEST 30 — 6% qty 1–20 + min $5",
      offerType: "product",
      discountType: "percentage",
      value: 6,
      priority: 12,
      conditions: {
        minimumQuantity: 1,
        maximumQuantity: 20,
        minimumSubtotal: 5,
      },
    },
  ];

  return scenarios.slice(0, COUNT).map((s) => ({
    ...s,
    title: `${s.title} [${RUN_TAG}]`,
  }));
}

async function main() {
  const scenarios = buildScenarios();
  console.log(`Store:     ${STORE}`);
  console.log(`Offers:    ${scenarios.length} child automatic offers`);
  console.log(`Run tag:   ${RUN_TAG}`);
  console.log(`Mode:      parent/child (size-capped metafields)\n`);

  const admin = createAdmin();

  const functionsData = await executeGraphql(
    `query {
      shopifyFunctions(first: 25) {
        nodes { id title apiType }
      }
    }`,
    {},
    "functions",
  );
  const functions =
    functionsData?.data?.shopifyFunctions?.nodes ||
    functionsData?.shopifyFunctions?.nodes ||
    [];
  const discountFunction =
    functions.find((f) =>
      String(f.apiType || "")
        .toLowerCase()
        .includes("discount"),
    ) || functions[0];

  if (!discountFunction?.id) {
    throw new Error("No Shopify Function found. Deploy app functions first.");
  }
  console.log(
    `Using function: ${discountFunction.title} (${discountFunction.id})\n`,
  );

  const created = [];
  const parentsUsed = new Map();
  const failures = [];

  for (let i = 0; i < scenarios.length; i += 1) {
    const s = scenarios[i];
    const kind = parentKindForOfferType(s.offerType);
    const rules = {
      offerType: s.offerType,
      discountType: s.discountType,
      value: s.value,
      buyQuantity: s.buyQuantity ?? 1,
      getQuantity: s.getQuantity ?? 1,
      includeCollectionIds: [],
      excludeCollectionIds: [],
      conditions: {
        includeProducts: [],
        excludeProducts: [],
        includeCollections: [],
        excludeCollections: [],
        vendors: s.conditions.vendors || [],
        excludeVendors: s.conditions.excludeVendors || [],
        customerTags: [],
        customerSegments: [],
        includeCustomers: [],
        countryEligibility: s.conditions.countryEligibility || "all",
        includeCountries: s.conditions.includeCountries || [],
        minimumSubtotal: s.conditions.minimumSubtotal || 0,
        maximumSubtotal: s.conditions.maximumSubtotal || 0,
        minimumQuantity: s.conditions.minimumQuantity || 0,
        maximumQuantity: s.conditions.maximumQuantity || 0,
        usageLimitPerCoupon: 0,
        usageLimitPerUser: 0,
        startDate: "",
        endDate: "",
      },
    };

    try {
      const child = buildChildFromRules(s.title, rules, {
        priority: s.priority || 10,
      });
      const result = await appendChildOffer(
        admin,
        discountFunction.id,
        kind,
        child,
        { allowCreateParent: true },
      );
      parentsUsed.set(result.parent.id, {
        id: result.parent.id,
        title: result.parent.title,
        kind,
      });
      created.push({
        childId: result.child.id,
        listId: `child:${result.parent.id}:${result.child.id}`,
        title: s.title,
        offerType: s.offerType,
        parentId: result.parent.id,
        parentTitle: result.parent.title,
        createdParent: result.createdParent,
      });
      console.log(
        `✓ ${i + 1}/${scenarios.length} ${s.title} → ${result.parent.title}${
          result.createdParent ? " (new parent)" : ""
        }`,
      );
    } catch (error) {
      const msg = error?.message || String(error);
      failures.push({ title: s.title, message: msg });
      console.log(`✗ ${i + 1}/${scenarios.length} ${s.title} → ${msg}`);
      if (/MAX_APP_DISCOUNTS|Limit of 25 automatic/i.test(msg)) {
        console.log("\nStopped: hit Shopify 25 active automatic parent limit.");
        break;
      }
    }
  }

  const parentList = [...parentsUsed.values()];
  const payload = {
    shop: STORE,
    savedAt: new Date().toISOString(),
    note:
      "Child offers on parent shells. Delete parents with: node scripts/delete-test-automatic-discounts.mjs",
    runTag: RUN_TAG,
    count: created.length,
    parents: parentList,
    children: created,
    // delete script expects coupons[].id = DiscountAutomaticNode GIDs
    coupons: parentList.map((p) => ({
      id: p.id,
      discountId: p.id,
      title: p.title,
      status: "ACTIVE",
      numericId: String(p.id).split("/").pop(),
    })),
    ids: parentList.map((p) => p.id),
  };
  await writeFile(IDS_FILE, JSON.stringify(payload, null, 2), "utf8");

  console.log("\n========== SUMMARY ==========");
  console.log(`Created children: ${created.length}`);
  console.log(`Failed:           ${failures.length}`);
  console.log(`Parent shells:    ${parentList.length}`);
  for (const p of parentList) {
    const n = created.filter((c) => c.parentId === p.id).length;
    console.log(`  - ${p.title} (${p.kind}): ${n} children`);
  }
  console.log(`IDs file: ${IDS_FILE}`);
  if (failures.length) {
    console.log("\nFailures:");
    for (const f of failures.slice(0, 8)) {
      console.log(`- ${f.title}: ${f.message}`);
    }
  }
  console.log("=============================\n");
  console.log(
    "Refresh the app — you should see all TEST offers in Your discounts.",
  );
}

main().catch((error) => {
  console.error("Script failed:", error?.message || error);
  process.exitCode = 1;
});
