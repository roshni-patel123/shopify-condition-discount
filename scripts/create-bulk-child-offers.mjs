/**
 * Create 1000+ automatic CHILD offers via batched parent metafield writes.
 * Uses incrementor + random values. Few Shopify API calls (pack many children
 * per parent save) + delay between writes to avoid rate limits.
 *
 * Usage:
 *   node scripts/create-bulk-child-offers.mjs
 *   node scripts/create-bulk-child-offers.mjs 1000
 *   node scripts/create-bulk-child-offers.mjs 1000 bigcommerce-migration-module-test-1.myshopify.com
 *   node scripts/create-bulk-child-offers.mjs 1000 bigcommerce-migration-module-test-1.myshopify.com 100 300
 *
 * Packs into max 2 Catalog parents × 3 compact metafield chunks (rules…rules_3).
 *
 * Usage:
 *   node scripts/create-bulk-child-offers.mjs
 *   node scripts/create-bulk-child-offers.mjs 1000
 *   node scripts/create-bulk-child-offers.mjs 1000 bigcommerce-migration-module-test-1.myshopify.com
 *   node scripts/create-bulk-child-offers.mjs 1000 bigcommerce-migration-module-test-1.myshopify.com 100 300
 *
 * Args: [count=1000] [store] [pageSize=100] [delayMs=300]
 *
 * Before re-seeding 1000 on a clean 2-parent setup, delete Catalog 3+ shells:
 *   node scripts/delete-test-automatic-discounts.mjs
 * (or deactivate Catalog 3+ in Admin → Discounts)
 */
import { spawn } from "node:child_process";
import { writeFile, readFile, mkdir } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import {
  appendChildrenBatch,
  buildBulkTestChild,
  PARENT_KIND,
} from "../app/discounts/parentEngine.server.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const IDS_FILE = join(__dirname, "test-automatic-discount-ids.json");
const WORK_DIR = join(tmpdir(), `bulk-child-offers-${randomUUID()}`);
const RUN_TAG = new Date()
  .toISOString()
  .replace(/[-:TZ.]/g, "")
  .slice(0, 14);

const COUNT = Math.max(1, Math.min(5000, Number(process.argv[2] || 1000)));
const STORE =
  process.argv[3] || "bigcommerce-migration-module-test-1.myshopify.com";
const PAGE_SIZE = Math.max(10, Math.min(500, Number(process.argv[4] || 100)));
const DELAY_MS = Math.max(0, Number(process.argv[5] || 300));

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

async function resolveFunctionId(admin) {
  const response = await admin.graphql(
    `#graphql
    query BulkSeedFunctions {
      shopifyFunctions(first: 25) {
        nodes { id title apiType }
      }
    }
    `,
  );
  const json = await response.json();
  const nodes = json?.data?.shopifyFunctions?.nodes || [];
  const preferred =
    nodes.find((n) => /migration-discount|discount-migration/i.test(n.title)) ||
    nodes.find((n) => /discount/i.test(n.apiType || "")) ||
    nodes[0];
  if (!preferred?.id) {
    throw new Error("No Shopify Function found. Deploy app functions first.");
  }
  return preferred;
}

async function main() {
  console.log("========== BULK CHILD CREATE ==========");
  console.log(`Store:     ${STORE}`);
  console.log(`Count:     ${COUNT}`);
  console.log(`Page size: ${PAGE_SIZE}`);
  console.log(`Delay ms:  ${DELAY_MS}`);
  console.log(`Parents:   max 2 Catalog (compact rules…rules_3)`);
  console.log(`Run tag:   ${RUN_TAG}`);
  console.log("=======================================\n");

  const admin = createAdmin();
  const discountFunction = await resolveFunctionId(admin);
  console.log(
    `Using function: ${discountFunction.title} (${discountFunction.id})\n`,
  );

  const allCreated = [];
  const allFailed = [];
  const parentsUsed = new Map();
  const totalPages = Math.ceil(COUNT / PAGE_SIZE);
  let hitParentCap = false;

  for (let page = 0; page < totalPages; page += 1) {
    if (hitParentCap) break;

    const start = page * PAGE_SIZE + 1;
    const end = Math.min((page + 1) * PAGE_SIZE, COUNT);
    const children = [];
    for (let i = start; i <= end; i += 1) {
      children.push(buildBulkTestChild(i, RUN_TAG));
    }

    console.log(
      `--- Page ${page + 1}/${totalPages}: indexes ${start}-${end} (${children.length}) ---`,
    );

    const result = await appendChildrenBatch(
      admin,
      discountFunction.id,
      PARENT_KIND.CATALOG,
      children,
      {
        delayMs: DELAY_MS,
        // Hard-capped at Catalog + Catalog 2; packs metafield chunks
        allowCreateParent: true,
        onProgress: (info) => {
          console.log(
            `  packed ${info.packed} → ${info.parentTitle} (total ${info.created}, left ${info.remaining})`,
          );
        },
      },
    );

    for (const row of result.created) {
      allCreated.push({
        ...row,
        listId: `child:${row.parentId}:${row.childId}`,
      });
    }
    for (const f of result.failed) {
      allFailed.push({
        title: f.child?.title,
        message: f.message,
      });
      if (/Hit Shopify 25|MAX_APP_DISCOUNTS|Limit of 25|Catalog parents are full|parent shells are full|metafield chunks full/i.test(f.message || "")) {
        hitParentCap = true;
      }
    }
    for (const p of result.parents) {
      parentsUsed.set(p.id, p);
    }

    // Persist after each page so progress survives interrupts
    const parentList = [...parentsUsed.values()];
    const payload = {
      shop: STORE,
      savedAt: new Date().toISOString(),
      note:
        "Bulk child offers on parent shells. Delete with: node scripts/delete-test-automatic-discounts.mjs",
      runTag: RUN_TAG,
      requested: COUNT,
      count: allCreated.length,
      failed: allFailed.length,
      parents: parentList,
      children: allCreated,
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

    console.log(
      `Page done: created ${result.created.length}, failed ${result.failed.length} (running total ${allCreated.length}/${COUNT})\n`,
    );
  }

  console.log("========== SUMMARY ==========");
  console.log(`Requested: ${COUNT}`);
  console.log(`Created:   ${allCreated.length}`);
  console.log(`Failed:    ${allFailed.length}`);
  console.log(`Parents:   ${parentsUsed.size}`);
  for (const p of parentsUsed.values()) {
    const n = allCreated.filter((c) => c.parentId === p.id).length;
    console.log(`  - ${p.title}: ${n} children this run`);
  }
  console.log(`IDs file: ${IDS_FILE}`);
  if (hitParentCap) {
    console.log(
      "\nStopped early: Catalog capacity full (max 2 parents × 3 chunks). Delete unused children or Catalog 3+ shells, then re-run.",
    );
  }
  if (allFailed.length) {
    console.log("\nSample failures:");
    for (const f of allFailed.slice(0, 5)) {
      console.log(`- ${f.title}: ${f.message}`);
    }
  }
  console.log("=============================\n");
}

main().catch((error) => {
  console.error("Script failed:", error?.message || error);
  process.exitCode = 1;
});
