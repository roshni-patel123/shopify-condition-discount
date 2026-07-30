/**
 * Delete test automatic discounts using IDs saved in
 * scripts/test-automatic-discount-ids.json
 *
 * Usage:
 *   npx shopify app execute --store YOUR-STORE.myshopify.com --query-file scripts/_delete-auto.graphql --variable-file scripts/_delete-one-vars.json
 *
 * Or bulk via this helper (uses Shopify CLI auth):
 *   node scripts/delete-test-automatic-discounts.mjs
 *   node scripts/delete-test-automatic-discounts.mjs bigcommerce-migration-module-test-1.myshopify.com
 */
import { spawn } from "node:child_process";
import { readFile, writeFile, mkdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const STORE =
  process.argv[2] || "bigcommerce-migration-module-test-1.myshopify.com";
const IDS_FILE = join(__dirname, "test-automatic-discount-ids.json");
const WORK_DIR = join(tmpdir(), `discount-delete-${randomUUID()}`);

const DELETE_MUTATION = `mutation DeleteAuto($id: ID!) {
  discountAutomaticDelete(id: $id) {
    deletedAutomaticDiscountId
    userErrors { field message code }
  }
}`;

function runCli(args) {
  return new Promise((resolve, reject) => {
    const child = spawn("npx", ["shopify", ...args], {
      cwd: join(__dirname, ".."),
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

async function main() {
  const saved = JSON.parse(await readFile(IDS_FILE, "utf8"));
  const ids = saved.ids || (saved.coupons || []).map((c) => c.id);
  if (!ids.length) {
    throw new Error(`No IDs in ${IDS_FILE}`);
  }

  console.log(`Store: ${STORE}`);
  console.log(`Deleting ${ids.length} discounts from ${IDS_FILE}...\n`);

  let deleted = 0;
  let failed = 0;

  for (let i = 0; i < ids.length; i += 1) {
    const id = ids[i];
    const title = saved.coupons?.[i]?.title || id;
    try {
      const data = await executeGraphql(
        DELETE_MUTATION,
        { id },
        `del-${i + 1}`,
      );
      const result = data?.discountAutomaticDelete;
      const errors = result?.userErrors || [];
      if (errors.length) {
        failed += 1;
        console.log(
          `[FAIL ${i + 1}/${ids.length}] ${title} -> ${errors.map((e) => e.message).join(" | ")}`,
        );
      } else {
        deleted += 1;
        console.log(`[OK ${i + 1}/${ids.length}] ${title}`);
      }
    } catch (error) {
      failed += 1;
      console.log(`[FAIL ${i + 1}/${ids.length}] ${title} -> ${error.message}`);
    }
  }

  console.log(`\nDeleted: ${deleted}  Failed: ${failed}`);
}

main().catch((error) => {
  console.error("Script failed:", error?.message || error);
  process.exitCode = 1;
});
