/**
 * Parent/child automatic discount engine (AIOD-style app list).
 *
 * Catalog: max 2 Shopify automatic parents. Each parent stores children across
 * a few ~8KB metafield chunks (rules, rules_2, rules_3) using compact encoding
 * so 1000+ offers fit without Catalog 3+.
 *
 * Function input queries are complexity-capped (~30), so chunk count stays low.
 *
 * Shipping: max 1 parent (same chunking).
 */

export const PARENT_CATALOG_TITLE = "Condition Discount — Catalog";
export const PARENT_SHIPPING_TITLE = "Condition Discount — Shipping";

/** Soft cap — Shopify Functions drop metafields above ~10,000 bytes. */
export const MAX_PARENT_METAFIELD_CHARS = 9900;

/**
 * Chunks per parent for admin storage (Function does NOT read all chunks).
 * Compact encoding keeps 1000+ offers in 2 parents × 3 chunks.
 */
export const MAX_RULES_CHUNKS = 3;

/**
 * Cart/checkout Function only evaluates this many offers (instruction budget).
 * Full catalog stays in rules/rules_2/rules_3 for the admin list.
 */
export const MAX_ACTIVE_CHILDREN = 25;

/** Metafield key read by the Function at cart time */
export const ACTIVE_RULES_KEY = "active";

/** Hard caps on Shopify automatic parent shells */
export const MAX_PARENTS_BY_KIND = {
  catalog: 2,
  shipping: 1,
};

export const PARENT_KIND = {
  CATALOG: "catalog",
  SHIPPING: "shipping",
};

export function parentKindForOfferType(offerType) {
  return offerType === "shipping" ? PARENT_KIND.SHIPPING : PARENT_KIND.CATALOG;
}

export function parentTitleBase(kind) {
  return kind === PARENT_KIND.SHIPPING
    ? PARENT_SHIPPING_TITLE
    : PARENT_CATALOG_TITLE;
}

export function isParentDiscountTitle(title) {
  const t = String(title || "");
  return (
    t === PARENT_CATALOG_TITLE ||
    t === PARENT_SHIPPING_TITLE ||
    t.startsWith(`${PARENT_CATALOG_TITLE} `) ||
    t.startsWith(`${PARENT_SHIPPING_TITLE} `)
  );
}

export function parentKindFromTitle(title) {
  const t = String(title || "");
  if (t === PARENT_SHIPPING_TITLE || t.startsWith(`${PARENT_SHIPPING_TITLE} `)) {
    return PARENT_KIND.SHIPPING;
  }
  if (t === PARENT_CATALOG_TITLE || t.startsWith(`${PARENT_CATALOG_TITLE} `)) {
    return PARENT_KIND.CATALOG;
  }
  return null;
}

export function parentIndexFromTitle(title) {
  const m = String(title || "").match(/ (\d+)$/);
  return m ? Number(m[1]) : 1;
}

function numberedParentTitle(base, index) {
  return index <= 1 ? base : `${base} ${index}`;
}

/** 0-based chunk index → metafield key */
export function rulesChunkKey(index) {
  const i = Number(index) || 0;
  return i <= 0 ? "rules" : `rules_${i + 1}`;
}

export function allRulesChunkKeys() {
  return Array.from({ length: MAX_RULES_CHUNKS }, (_, i) => rulesChunkKey(i));
}

const OFFER_TYPE_TO_CODE = { product: 0, order: 1, bxgy: 2, shipping: 3 };
const OFFER_CODE_TO_TYPE = ["product", "order", "bxgy", "shipping"];

const COND_PACK = {
  minimumSubtotal: "ms",
  maximumSubtotal: "xs",
  minimumQuantity: "mq",
  maximumQuantity: "xq",
  vendors: "v",
  excludeVendors: "xv",
  customerTags: "t",
  includeCustomers: "cu",
  includeCollections: "ic",
  excludeCollections: "xc",
  includeProducts: "ip",
  excludeProducts: "ep",
  countryEligibility: "ce",
  includeCountries: "cc",
  customerSegments: "cs",
};
const COND_UNPACK = Object.fromEntries(
  Object.entries(COND_PACK).map(([k, v]) => [v, k]),
);

function packConditions(conditions) {
  const out = {};
  for (const [key, value] of Object.entries(conditions || {})) {
    const short = COND_PACK[key];
    if (!short) continue;
    if (Array.isArray(value) && value.length === 0) continue;
    if (value === "" || value === null || value === undefined) continue;
    if (typeof value === "number" && value === 0) continue;
    if (key === "countryEligibility" && value === "all") continue;
    out[short] = value;
  }
  return Object.keys(out).length ? out : null;
}

function unpackConditions(packed) {
  if (!packed || typeof packed !== "object") return {};
  const out = {};
  for (const [short, value] of Object.entries(packed)) {
    if (short === "e" || short === "bq" || short === "gq" || short === "ic" || short === "xc" || short === "c") {
      continue;
    }
    const key = COND_UNPACK[short];
    if (key) out[key] = value;
  }
  return out;
}

/** Compact row for metafield storage: [id, title, ot, dt, value, priority, extra?] */
export function packChild(child) {
  const lean = leanChild(child);
  const row = [
    lean.id,
    lean.title,
    OFFER_TYPE_TO_CODE[lean.offerType] ?? 0,
    lean.discountType === "fixed" ? 1 : 0,
    lean.value,
    Number(lean.priority) || 10,
  ];
  const extra = {};
  if (lean.enabled === false) extra.e = 0;
  if (lean.buyQuantity) extra.bq = lean.buyQuantity;
  if (lean.getQuantity) extra.gq = lean.getQuantity;
  if (lean.includeCollectionIds?.length) extra.ic = lean.includeCollectionIds;
  if (lean.excludeCollectionIds?.length) extra.xc = lean.excludeCollectionIds;
  const cond = packConditions(lean.conditions);
  if (cond) extra.c = cond;
  if (Object.keys(extra).length) row.push(extra);
  return row;
}

export function unpackChild(row) {
  if (!row) return null;
  if (!Array.isArray(row)) {
    return leanChild(row);
  }
  const [id, title, ot, dt, value, priority, extra] = row;
  const conditions =
    extra && typeof extra === "object" && extra.c
      ? unpackConditions(extra.c)
      : {};
  return leanChild({
    id,
    title,
    enabled: extra?.e === 0 ? false : true,
    offerType: OFFER_CODE_TO_TYPE[ot] || "product",
    discountType: dt === 1 ? "fixed" : "percentage",
    value,
    priority: priority ?? 10,
    buyQuantity: extra?.bq,
    getQuantity: extra?.gq,
    includeCollectionIds: extra?.ic || [],
    excludeCollectionIds: extra?.xc || [],
    conditions,
  });
}

/** Drop empty/default fields so parent metafields stay small enough for Functions. */
export function leanChild(child) {
  if (!child || typeof child !== "object") return child;
  const conditions = leanConditions(child.conditions || {});
  const out = {
    id: child.id,
    title: child.title,
    enabled: child.enabled !== false,
    offerType: child.offerType || "product",
    discountType: child.discountType,
    value: child.value,
    priority: Number(child.priority) || 10,
  };
  if (child.buyQuantity && Number(child.buyQuantity) !== 1) {
    out.buyQuantity = child.buyQuantity;
  }
  if (child.getQuantity && Number(child.getQuantity) !== 1) {
    out.getQuantity = child.getQuantity;
  }
  const includeCollectionIds = (child.includeCollectionIds || []).filter(Boolean);
  const excludeCollectionIds = (child.excludeCollectionIds || []).filter(Boolean);
  if (includeCollectionIds.length) out.includeCollectionIds = includeCollectionIds;
  if (excludeCollectionIds.length) out.excludeCollectionIds = excludeCollectionIds;
  if (Object.keys(conditions).length) out.conditions = conditions;
  return out;
}

function leanConditions(conditions) {
  const out = {};
  for (const [key, value] of Object.entries(conditions || {})) {
    if (
      key === "includeCollectionProductIds" ||
      key === "excludeCollectionProductIds"
    ) {
      continue;
    }
    if (Array.isArray(value)) {
      if (value.length === 0) continue;
      out[key] = value;
      continue;
    }
    if (value === "" || value === null || value === undefined) continue;
    if (typeof value === "number" && value === 0) continue;
    if (key === "countryEligibility" && value === "all") continue;
    out[key] = value;
  }
  return out;
}

export function normalizeRules(raw) {
  let parsed = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw || "{}");
    } catch {
      parsed = {};
    }
  }
  if (!parsed || typeof parsed !== "object") parsed = {};

  // Compact v3 chunk: { v:3, ic, ec, ct, c: [[id,title,...], ...] }
  if (Number(parsed.v) === 3 && Array.isArray(parsed.c)) {
    return withCollectionUnions({
      version: 3,
      isParent: true,
      includeCollectionIds: parsed.ic || parsed.includeCollectionIds || [],
      excludeCollectionIds: parsed.ec || parsed.excludeCollectionIds || [],
      customerTagsUnion: parsed.ct || parsed.customerTagsUnion || [],
      children: parsed.c.map(unpackChild).filter(Boolean),
    });
  }

  if (Array.isArray(parsed.children)) {
    return withCollectionUnions({
      version: Number(parsed.version) || 2,
      isParent: Boolean(parsed.isParent),
      includeCollectionIds: parsed.includeCollectionIds || [],
      excludeCollectionIds: parsed.excludeCollectionIds || [],
      children: parsed.children.filter(Boolean).map((row) =>
        Array.isArray(row) ? unpackChild(row) : leanChild(row),
      ),
    });
  }

  if (Array.isArray(parsed.rules)) {
    return withCollectionUnions({
      version: 2,
      isParent: Boolean(parsed.isParent),
      includeCollectionIds: parsed.includeCollectionIds || [],
      excludeCollectionIds: parsed.excludeCollectionIds || [],
      children: parsed.rules.filter(Boolean).map(leanChild),
    });
  }

  if (parsed.offerType || parsed.discountType || parsed.conditions) {
    return withCollectionUnions({
      version: 2,
      isParent: false,
      includeCollectionIds: parsed.includeCollectionIds || [],
      excludeCollectionIds: parsed.excludeCollectionIds || [],
      children: [
        leanChild({
          id: "legacy",
          title: parsed.title || "Legacy rule",
          enabled: true,
          offerType: parsed.offerType || "product",
          discountType: parsed.discountType,
          value: parsed.value,
          buyQuantity: parsed.buyQuantity ?? 1,
          getQuantity: parsed.getQuantity ?? 1,
          includeCollectionIds: parsed.includeCollectionIds || [],
          excludeCollectionIds: parsed.excludeCollectionIds || [],
          conditions: parsed.conditions || {},
        }),
      ],
    });
  }

  return withCollectionUnions({
    version: 2,
    isParent: Boolean(parsed.isParent),
    includeCollectionIds: [],
    excludeCollectionIds: [],
    children: [],
  });
}

export function withCollectionUnions(payload) {
  const include = new Set();
  const exclude = new Set();
  const customerTags = new Set();
  const children = (payload.children || []).map(leanChild);

  for (const child of children) {
    for (const id of child.includeCollectionIds ||
      child.conditions?.includeCollections ||
      []) {
      if (id) include.add(id);
    }
    for (const id of child.excludeCollectionIds ||
      child.conditions?.excludeCollections ||
      []) {
      if (id) exclude.add(id);
    }
    for (const tag of child.conditions?.customerTags || []) {
      const cleaned = String(tag || "").trim();
      if (cleaned && cleaned !== "[]") customerTags.add(cleaned);
    }
  }

  return {
    version: 2,
    isParent: true,
    includeCollectionIds: [...include],
    excludeCollectionIds: [...exclude],
    customerTagsUnion: [...customerTags],
    children,
  };
}

export function metafieldCharCount(payload) {
  return JSON.stringify(
    withCollectionUnions({
      ...payload,
      isParent: true,
      children: payload.children || [],
    }),
  ).length;
}

function chunkPayloadSize(children, { withUnions, allChildrenForUnions }) {
  return JSON.stringify(
    buildChunkJson(children, {
      withUnions,
      allChildren: allChildrenForUnions || children,
    }),
  ).length;
}

/**
 * Split children into ≤ MAX_RULES_CHUNKS packs under the size cap.
 * Chunk 0 (rules) carries collection/tag unions for Function input variables.
 */
export function partitionChildrenIntoChunks(allChildren) {
  const lean = (allChildren || []).filter(Boolean).map(leanChild);
  if (!lean.length) {
    return [[]];
  }

  const chunks = [];
  let current = [];

  for (const child of lean) {
    const trial = [...current, child];
    const isFirstChunk = chunks.length === 0;
    const size = chunkPayloadSize(trial, {
      withUnions: isFirstChunk,
      allChildrenForUnions: lean,
    });

    if (current.length > 0 && size > MAX_PARENT_METAFIELD_CHARS) {
      chunks.push(current);
      current = [child];
      if (chunks.length >= MAX_RULES_CHUNKS) {
        return null;
      }
      const firstOfNext = chunkPayloadSize(current, {
        withUnions: false,
        allChildrenForUnions: lean,
      });
      if (firstOfNext > MAX_PARENT_METAFIELD_CHARS) {
        return null;
      }
      continue;
    }

    if (current.length === 0 && size > MAX_PARENT_METAFIELD_CHARS) {
      if (isFirstChunk) {
        const alone = chunkPayloadSize([child], {
          withUnions: true,
          allChildrenForUnions: [child],
        });
        if (alone > MAX_PARENT_METAFIELD_CHARS) return null;
      }
      return null;
    }

    current = trial;
  }

  if (current.length) {
    if (chunks.length >= MAX_RULES_CHUNKS) return null;
    chunks.push(current);
  }

  return chunks.length ? chunks : [[]];
}

export function canFitChildOnParent(allChildren, child) {
  const next = [...(allChildren || []).map(leanChild), leanChild(child)];
  return partitionChildrenIntoChunks(next) !== null;
}

export function canFitChild(parentRules, child) {
  return canFitChildOnParent(parentRules?.children || [], child);
}

function buildChunkJson(children, { withUnions, allChildren }) {
  const packed = (children || []).map(packChild);
  if (withUnions) {
    const unions = withCollectionUnions({
      children: allChildren || children,
    });
    return {
      v: 3,
      p: 1,
      includeCollectionIds: unions.includeCollectionIds,
      excludeCollectionIds: unions.excludeCollectionIds,
      customerTagsUnion: unions.customerTagsUnion,
      c: packed,
    };
  }
  return {
    v: 3,
    p: 1,
    c: packed,
  };
}

function childSpecificityScore(child) {
  const c = child?.conditions || {};
  let score = 0;
  const bump = (arr) => {
    if (Array.isArray(arr) && arr.length) score += 2;
  };
  bump(c.includeProducts);
  bump(c.excludeProducts);
  bump(c.includeCollections || child?.includeCollectionIds);
  bump(c.excludeCollections || child?.excludeCollectionIds);
  bump(c.vendors);
  bump(c.excludeVendors);
  bump(c.customerTags);
  bump(c.includeCustomers);
  bump(c.includeCountries);
  if (Number(c.minimumSubtotal) > 0) score += 1;
  if (Number(c.maximumSubtotal) > 0) score += 1;
  if (Number(c.minimumQuantity) > 0) score += 1;
  if (Number(c.maximumQuantity) > 0) score += 1;
  return score;
}

/**
 * Pick a small hot-set for cart Function evaluation (avoids instruction limit).
 * Lower priority wins; specific offers preferred over catch-alls as tie-break.
 */
export function selectActiveChildren(
  allChildren,
  limit = MAX_ACTIVE_CHILDREN,
) {
  const enabled = (allChildren || [])
    .filter((c) => c && c.enabled !== false)
    .map(leanChild);
  const ranked = [...enabled].sort((a, b) => {
    const pa = Number(a.priority) || 10;
    const pb = Number(b.priority) || 10;
    if (pa !== pb) return pa - pb;
    return childSpecificityScore(b) - childSpecificityScore(a);
  });
  // Ensure at least one catch-all stays in the hot set when space allows
  const selected = ranked.slice(0, limit);
  if (selected.length >= limit) {
    const hasCatchAll = selected.some((c) => childSpecificityScore(c) === 0);
    if (!hasCatchAll) {
      const catchAll = ranked.find((c) => childSpecificityScore(c) === 0);
      if (catchAll) {
        selected[selected.length - 1] = catchAll;
      }
    }
  }
  return selected;
}

function buildActiveJson(allChildren) {
  const active = selectActiveChildren(allChildren, MAX_ACTIVE_CHILDREN);
  return buildChunkJson(active, {
    withUnions: true,
    allChildren: active,
  });
}

const CHUNK_METAFIELD_SELECTION = allRulesChunkKeys()
  .map((key, i) => {
    const alias = i === 0 ? "rules" : `rules${i + 1}`;
    return `${alias}: metafield(namespace: "migration", key: "${key}") { value }`;
  })
  .join("\n          ");

function mergeChunkValuesFromNode(node) {
  const children = [];
  for (let i = 0; i < MAX_RULES_CHUNKS; i += 1) {
    const alias = i === 0 ? "rules" : `rules${i + 1}`;
    const raw = node?.[alias]?.value;
    if (!raw) continue;
    const normalized = normalizeRules(raw);
    children.push(...(normalized.children || []));
  }
  // Legacy single metafield field name
  if (!children.length && node?.metafield?.value) {
    return normalizeRules(node.metafield.value);
  }
  return withCollectionUnions({ isParent: true, children });
}

export async function loadParentRules(admin, discountNodeId) {
  const response = await admin.graphql(
    `#graphql
    query ParentRulesChunks($id: ID!) {
      discountNode(id: $id) {
        id
        ${CHUNK_METAFIELD_SELECTION}
      }
    }
    `,
    { variables: { id: discountNodeId } },
  );
  const json = await response.json();
  if (json.errors?.length) {
    throw new Error(json.errors.map((e) => e.message).join("; "));
  }
  return mergeChunkValuesFromNode(json?.data?.discountNode);
}

/**
 * Save all children for a parent into storage chunks + a small `active` hot-set
 * that the cart Function reads (instruction-limit safe).
 */
export async function saveParentRules(admin, ownerId, payload) {
  const allChildren = (payload?.children || []).map(leanChild);
  const chunks = partitionChildrenIntoChunks(allChildren);
  if (chunks === null) {
    throw new Error(
      `Parent metafield chunks full (${allChildren.length} children). Max ${MAX_RULES_CHUNKS} × ~${MAX_PARENT_METAFIELD_CHARS} chars — delete unused offers.`,
    );
  }

  const metafields = [];
  for (let i = 0; i < MAX_RULES_CHUNKS; i += 1) {
    const children = chunks[i] || [];
    const body = buildChunkJson(children, {
      withUnions: i === 0,
      allChildren,
    });
    const size = JSON.stringify(body).length;
    if (children.length && size > MAX_PARENT_METAFIELD_CHARS) {
      throw new Error(
        `Parent metafield too large (${size} chars on ${rulesChunkKey(i)}).`,
      );
    }
    metafields.push({
      ownerId,
      namespace: "migration",
      key: rulesChunkKey(i),
      type: "json",
      value: JSON.stringify(body),
    });
  }

  const activeBody = buildActiveJson(allChildren);
  metafields.push({
    ownerId,
    namespace: "migration",
    key: ACTIVE_RULES_KEY,
    type: "json",
    value: JSON.stringify(activeBody),
  });

  const response = await admin.graphql(
    `#graphql
    mutation SaveParentRuleChunks($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        metafields { id key }
        userErrors { field message }
      }
    }
    `,
    { variables: { metafields } },
  );
  const json = await response.json();
  const userErrors = json?.data?.metafieldsSet?.userErrors || [];
  if (userErrors.length) {
    throw new Error(userErrors.map((e) => e.message).join("; "));
  }
  return withCollectionUnions({ isParent: true, children: allChildren });
}

async function createParent(admin, { title, functionId, discountClasses }) {
  const emptyRules = withCollectionUnions({
    version: 2,
    isParent: true,
    children: [],
  });

  const response = await admin.graphql(
    `#graphql
    mutation CreateParent($automaticAppDiscount: DiscountAutomaticAppInput!) {
      discountAutomaticAppCreate(automaticAppDiscount: $automaticAppDiscount) {
        automaticAppDiscount { discountId }
        userErrors { field message code }
      }
    }
    `,
    {
      variables: {
        automaticAppDiscount: {
          title,
          functionId,
          startsAt: new Date().toISOString(),
          discountClasses,
          context: { all: "ALL" },
          metafields: [
            {
              namespace: "migration",
              key: "rules",
              type: "json",
              value: JSON.stringify(emptyRules),
            },
          ],
        },
      },
    },
  );
  const json = await response.json();
  const result = json?.data?.discountAutomaticAppCreate;
  const userErrors = result?.userErrors || [];
  if (userErrors.length) {
    throw new Error(
      userErrors.map((e) => `${e.code || "ERROR"}: ${e.message}`).join(" | "),
    );
  }
  const discountId = result?.automaticAppDiscount?.discountId;
  if (!discountId) {
    throw new Error("Failed to create parent automatic discount.");
  }
  return {
    id: discountId,
    title,
    status: "ACTIVE",
    functionId,
    rules: emptyRules,
  };
}

/**
 * List parent shells for a kind. Catalog returns at most index 1–2 for writes;
 * higher-numbered legacy shells are still returned but marked overCap.
 */
export async function listParentsByKind(admin, kind) {
  const response = await admin.graphql(
    `#graphql
    query ListAppAutomaticParents {
      discountNodes(first: 50, reverse: true, query: "type:app") {
        nodes {
          id
          ${CHUNK_METAFIELD_SELECTION}
          discount {
            __typename
            ... on DiscountAutomaticApp {
              title
              status
              appDiscountType { functionId }
            }
          }
        }
      }
    }
    `,
  );
  const json = await response.json();
  const nodes = json?.data?.discountNodes?.nodes || [];
  const parents = [];
  const maxParents = MAX_PARENTS_BY_KIND[kind] || 1;

  for (const node of nodes) {
    if (node.discount?.__typename !== "DiscountAutomaticApp") continue;
    const title = node.discount.title || "";
    if (!isParentDiscountTitle(title)) continue;
    if (parentKindFromTitle(title) !== kind) continue;
    const rules = mergeChunkValuesFromNode(node);
    const index = parentIndexFromTitle(title);
    parents.push({
      id: node.id,
      title,
      status: node.discount.status,
      functionId: node.discount.appDiscountType?.functionId,
      rules: { ...rules, isParent: true },
      parentIndex: index,
      overCap: index > maxParents,
    });
  }

  parents.sort((a, b) => a.parentIndex - b.parentIndex);
  return parents;
}

/** Parents that may receive new children (within cap). */
export function writableParents(parents, kind) {
  const maxParents = MAX_PARENTS_BY_KIND[kind] || 1;
  return (parents || []).filter(
    (p) =>
      !p.overCap &&
      parentIndexFromTitle(p.title) <= maxParents &&
      String(p.status).toUpperCase() === "ACTIVE",
  );
}

function discountClassesForKind(kind) {
  return kind === PARENT_KIND.SHIPPING
    ? ["SHIPPING"]
    : ["PRODUCT", "ORDER"];
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function nextParentIndex(parents) {
  const usedIndexes = new Set(
    parents.map((p) => parentIndexFromTitle(p.title)),
  );
  let nextIndex = 1;
  while (usedIndexes.has(nextIndex)) nextIndex += 1;
  return nextIndex;
}

/**
 * @param {boolean|'ifNone'} allowCreateParent
 * Caps at MAX_PARENTS_BY_KIND even when allowCreateParent === true.
 */
function shouldCreateParent(allowCreateParent, parents, kind) {
  const maxParents = MAX_PARENTS_BY_KIND[kind] || 1;
  const withinCap = parents.filter(
    (p) => parentIndexFromTitle(p.title) <= maxParents,
  );
  if (withinCap.length >= maxParents) return false;
  if (allowCreateParent === true) return true;
  if (allowCreateParent === false) return false;
  return withinCap.length === 0;
}

const PARENT_FULL_MESSAGE =
  "Catalog parents are full (max 2 parents × 3 metafield chunks). Delete unused child offers to free space — Catalog 3+ will not be created.";

/**
 * Append many children with chunk packing across at most 2 Catalog parents.
 */
export async function appendChildrenBatch(
  admin,
  functionId,
  kind,
  children,
  options = {},
) {
  if (!functionId) {
    throw new Error("functionId is required.");
  }

  const delayMs = Math.max(0, Number(options.delayMs) || 250);
  const allowCreateParent =
    options.allowCreateParent === undefined
      ? "ifNone"
      : options.allowCreateParent;
  const onProgress =
    typeof options.onProgress === "function" ? options.onProgress : null;

  const queue = (children || []).map(leanChild);
  const created = [];
  const failed = [];
  const parentsTouched = new Map();

  let parents = await listParentsByKind(admin, kind);

  const findOpenParent = () =>
    writableParents(parents, kind).find(
      (p) => queue[0] && canFitChildOnParent(p.rules.children || [], queue[0]),
    );

  while (queue.length) {
    const next = queue[0];
    if (metafieldCharCount({ children: [next] }) > MAX_PARENT_METAFIELD_CHARS) {
      failed.push({
        child: next,
        message: "Offer rules too large for a Function metafield.",
      });
      queue.shift();
      continue;
    }

    let parent = findOpenParent();
    let createdParent = false;

    if (!parent) {
      if (!shouldCreateParent(allowCreateParent, parents, kind)) {
        for (const left of queue) {
          failed.push({ child: left, message: PARENT_FULL_MESSAGE });
        }
        queue.length = 0;
        break;
      }

      const maxParents = MAX_PARENTS_BY_KIND[kind] || 1;
      const nextIndex = nextParentIndex(
        parents.filter((p) => parentIndexFromTitle(p.title) <= maxParents),
      );
      if (nextIndex > maxParents) {
        for (const left of queue) {
          failed.push({ child: left, message: PARENT_FULL_MESSAGE });
        }
        queue.length = 0;
        break;
      }

      const title = numberedParentTitle(parentTitleBase(kind), nextIndex);
      try {
        const shell = await createParent(admin, {
          title,
          functionId,
          discountClasses: discountClassesForKind(kind),
        });
        if (delayMs) await sleep(delayMs);
        parent = { ...shell, parentIndex: nextIndex, overCap: false };
        parents.push(parent);
        createdParent = true;
      } catch (error) {
        const msg = error?.message || String(error);
        if (/MAX_APP_DISCOUNTS|Limit of 25 automatic/i.test(msg)) {
          for (const left of queue) {
            failed.push({
              child: left,
              message: "Hit Shopify 25 active automatic parent limit.",
            });
          }
          queue.length = 0;
          break;
        }
        failed.push({ child: next, message: msg });
        queue.shift();
        continue;
      }
    }

    const existing = [...(parent.rules.children || [])];
    const packed = [];
    let working = [...existing];

    while (queue.length && canFitChildOnParent(working, queue[0])) {
      const child = queue.shift();
      working = [...working, child];
      packed.push(child);
    }

    if (!packed.length) {
      failed.push({
        child: queue.shift(),
        message: "Could not pack child into parent chunks.",
      });
      continue;
    }

    await saveParentRules(admin, parent.id, {
      isParent: true,
      children: working,
    });
    if (delayMs) await sleep(delayMs);

    parent.rules = withCollectionUnions({ isParent: true, children: working });
    parentsTouched.set(parent.id, {
      id: parent.id,
      title: parent.title,
      kind,
      childCount: working.length,
      createdParent,
    });

    for (const child of packed) {
      created.push({
        childId: child.id,
        title: child.title,
        parentId: parent.id,
        parentTitle: parent.title,
        createdParent,
      });
    }

    if (onProgress) {
      onProgress({
        created: created.length,
        remaining: queue.length,
        failed: failed.length,
        parentId: parent.id,
        parentTitle: parent.title,
        packed: packed.length,
      });
    }
  }

  return {
    created,
    failed,
    parents: [...parentsTouched.values()],
  };
}

/**
 * Append one child into an existing Catalog/Shipping parent chunk pack.
 * Creates at most Catalog + Catalog 2 (never Catalog 3+).
 */
export async function appendChildOffer(
  admin,
  functionId,
  kind,
  child,
  options = {},
) {
  if (!functionId) {
    throw new Error("functionId is required.");
  }

  const lean = leanChild(child);
  if (metafieldCharCount({ children: [lean] }) > MAX_PARENT_METAFIELD_CHARS) {
    throw new Error(
      "This offer's rules are too large for a Function metafield. Reduce products/collections/tags and try again.",
    );
  }

  const allowCreateParent =
    options.allowCreateParent === undefined
      ? "ifNone"
      : options.allowCreateParent;

  let parents = await listParentsByKind(admin, kind);

  for (const parent of writableParents(parents, kind)) {
    if (!canFitChildOnParent(parent.rules.children || [], lean)) continue;

    const nextChildren = [...(parent.rules.children || []), lean];
    await saveParentRules(admin, parent.id, {
      isParent: true,
      children: nextChildren,
    });
    return {
      parent: {
        ...parent,
        rules: withCollectionUnions({ isParent: true, children: nextChildren }),
      },
      child: lean,
      createdParent: false,
    };
  }

  if (!shouldCreateParent(allowCreateParent, parents, kind)) {
    throw new Error(PARENT_FULL_MESSAGE);
  }

  const maxParents = MAX_PARENTS_BY_KIND[kind] || 1;
  const nextIndex = nextParentIndex(
    parents.filter((p) => parentIndexFromTitle(p.title) <= maxParents),
  );
  if (nextIndex > maxParents) {
    throw new Error(PARENT_FULL_MESSAGE);
  }

  const title = numberedParentTitle(parentTitleBase(kind), nextIndex);
  const created = await createParent(admin, {
    title,
    functionId,
    discountClasses: discountClassesForKind(kind),
  });

  await saveParentRules(admin, created.id, {
    isParent: true,
    children: [lean],
  });

  return {
    parent: {
      ...created,
      rules: withCollectionUnions({ isParent: true, children: [lean] }),
    },
    child: lean,
    createdParent: true,
  };
}

/** Ultra-lean child for bulk API / seed scripts. */
export function buildBulkTestChild(index, runTag, extras = {}) {
  const i = Number(index) || 1;
  const rand = Math.floor(Math.random() * 9000) + 1000;
  const value =
    extras.value != null
      ? Number(extras.value)
      : [1, 2, 3, 5, 8, 10, 12, 15, 18, 20][i % 10];
  const priority =
    extras.priority != null ? Number(extras.priority) : 10 + (i % 5);
  const offerType = extras.offerType || "product";
  const discountType = extras.discountType || "percentage";
  const conditions = {};
  const mode = i % 5;
  if (mode === 1) conditions.minimumSubtotal = 10 + (i % 40);
  if (mode === 2) conditions.minimumQuantity = 1 + (i % 4);
  if (mode === 3) conditions.maximumQuantity = 5 + (i % 8);

  return leanChild({
    id: `b${i}_${rand.toString(36)}`,
    title: `B${i} ${value}%`,
    enabled: true,
    offerType,
    discountType,
    value,
    priority,
    conditions,
  });
}

export function childrenToListRows(parent, kind) {
  const children = parent?.rules?.children || [];
  return children.map((child) => ({
    id: `child:${parent.id}:${child.id}`,
    childId: child.id,
    parentId: parent.id,
    parentTitle: parent.title,
    parentKind: kind,
    isChild: true,
    __typename: "DiscountChild",
    title: child.title || "Untitled",
    status: child.enabled === false ? "EXPIRED" : "ACTIVE",
    offerType: child.offerType,
    discountType: child.discountType,
    value: child.value,
    buyQuantity: child.buyQuantity ?? 1,
    getQuantity: child.getQuantity ?? 1,
    priority: child.priority ?? 10,
    includeCollectionIds: child.includeCollectionIds || [],
    excludeCollectionIds: child.excludeCollectionIds || [],
    conditions: child.conditions || {},
    enabled: child.enabled !== false,
  }));
}

export function buildChildFromRules(title, rules, extras = {}) {
  return leanChild({
    id:
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `child_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
    title,
    enabled: true,
    offerType: rules.offerType,
    discountType: rules.discountType,
    value: rules.value,
    buyQuantity: rules.buyQuantity ?? 1,
    getQuantity: rules.getQuantity ?? 1,
    priority: Number(extras.priority) || 10,
    includeCollectionIds: rules.includeCollectionIds || [],
    excludeCollectionIds: rules.excludeCollectionIds || [],
    conditions: rules.conditions || {},
  });
}

export function parseChildListId(id) {
  if (!String(id).startsWith("child:")) return null;
  const parts = String(id).split(":");
  if (parts.length < 3) return null;
  const childId = parts[parts.length - 1];
  const parentId = parts.slice(1, -1).join(":");
  return { parentId, childId };
}
