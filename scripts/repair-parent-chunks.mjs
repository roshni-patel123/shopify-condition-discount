/**
 * Re-save Catalog / Catalog 2 parent chunks so Function input.variables keys
 * (includeCollectionIds, excludeCollectionIds, customerTagsUnion) are correct
 * and compact v3 encoding is consistent.
 *
 * Usage:
 *   node scripts/repair-parent-chunks.mjs
 *   node scripts/repair-parent-chunks.mjs bigcommerce-migration-module-test-1.myshopify.com
 */
import { spawn } from "node:child_process";
import { writeFile, readFile, mkdir } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import {
  listParentsByKind,
  saveParentRules,
  PARENT_KIND,
  writableParents,
} from "../app/discounts/parentEngine.server.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const WORK_DIR = join(tmpdir(), `repair-chunks-${randomUUID()}`);
const STORE =
  process.argv[2] || "bigcommerce-migration-module-test-1.myshopify.com";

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

async function main() {
  console.log(`Repairing parent chunks on ${STORE}…\n`);
  const admin = createAdmin();

  for (const kind of [PARENT_KIND.CATALOG, PARENT_KIND.SHIPPING]) {
    const parents = await listParentsByKind(admin, kind);
    const targets = writableParents(parents, kind);
    console.log(
      `${kind}: ${parents.length} listed, ${targets.length} writable`,
    );

    for (const parent of targets) {
      const count = parent.rules?.children?.length || 0;
      console.log(`  Rewriting ${parent.title} (${count} children)…`);
      await saveParentRules(admin, parent.id, {
        isParent: true,
        children: parent.rules?.children || [],
      });
      console.log(`  ✓ ${parent.title}`);
    }
  }

  console.log("\nDone. Refresh the cart — automatic discounts should apply.");
}

main().catch((error) => {
  console.error("Repair failed:", error?.message || error);
  process.exitCode = 1;
});
