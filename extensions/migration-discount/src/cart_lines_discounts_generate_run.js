import {
  OrderDiscountSelectionStrategy,
  ProductDiscountSelectionStrategy,
} from '../generated/api';

/**
 * @typedef {import("../generated/api").RunInput} RunInput
 * @typedef {import("../generated/api").FunctionRunResult} FunctionRunResult
 */

/**
 * Case-insensitive vendor match (e.g. "Savvy" matches "SAVVY OFFROAD").
 * @param {string | null | undefined} vendor
 * @param {string[]} vendorList
 */
function vendorMatches(vendor, vendorList) {
  if (!vendor || vendorList.length === 0) return false;
  const normalizedVendor = vendor.trim().toLowerCase();
  return vendorList.some((entry) => {
    const normalizedEntry = entry.trim().toLowerCase();
    return (
      normalizedVendor === normalizedEntry ||
      normalizedVendor.includes(normalizedEntry) ||
      normalizedEntry.includes(normalizedVendor)
    );
  });
}

/**
 * A line is eligible when it passes exclusions and matches at least one
 * configured inclusion (product OR collection OR vendor).
 * Collection match uses live inAnyCollection OR resolved product IDs saved at config time.
 */
function isLineEligible(line, conditions) {
  if (line.merchandise.__typename !== "ProductVariant") {
    return false;
  }

  const includeProducts = conditions.includeProducts || [];
  const excludeProducts = conditions.excludeProducts || [];
  const includeCollections = conditions.includeCollections || [];
  const excludeCollections = conditions.excludeCollections || [];
  const includeCollectionProductIds =
    conditions.includeCollectionProductIds || [];
  const excludeCollectionProductIds =
    conditions.excludeCollectionProductIds || [];
  const vendors = conditions.vendors || [];
  const excludeVendors = conditions.excludeVendors || [];

  const product = line.merchandise.product;
  const productId = product.id;
  const vendor = product.vendor;
  const inIncludeCollections = Boolean(product.inIncludeCollections);
  const inExcludeCollections = Boolean(product.inExcludeCollections);

  // ── Exclusions (any match → not eligible) ──
  if (excludeProducts.length > 0 && excludeProducts.includes(productId)) {
    return false;
  }
  if (excludeVendors.length > 0 && vendorMatches(vendor, excludeVendors)) {
    return false;
  }
  if (
    excludeCollections.length > 0 &&
    (inExcludeCollections || excludeCollectionProductIds.includes(productId))
  ) {
    return false;
  }

  // ── Inclusions (must match at least one if any are configured) ──
  const hasIncludeProducts = includeProducts.length > 0;
  const hasIncludeCollections =
    includeCollections.length > 0 || includeCollectionProductIds.length > 0;
  const hasIncludeVendors = vendors.length > 0;
  const hasInclusions =
    hasIncludeProducts || hasIncludeCollections || hasIncludeVendors;

  if (!hasInclusions) {
    return true;
  }

  if (hasIncludeProducts && includeProducts.includes(productId)) {
    return true;
  }
  if (
    hasIncludeCollections &&
    (inIncludeCollections || includeCollectionProductIds.includes(productId))
  ) {
    return true;
  }
  if (hasIncludeVendors && vendorMatches(vendor, vendors)) {
    return true;
  }

  return false;
}

/**
 * Sum quantity of eligible product lines only.
 */
function getEligibleQuantity(lines, conditions) {
  let qty = 0;
  for (const line of lines) {
    if (isLineEligible(line, conditions)) {
      qty += Number(line.quantity) || 0;
    }
  }
  return qty;
}

/**
 * Tags the buyer currently has (from hasTags Function input).
 */
function getCustomerTagSet(input) {
  const rows = input.cart.buyerIdentity?.customer?.hasTags || [];
  const set = new Set();
  for (const row of rows) {
    if (row?.hasTag && row.tag) {
      set.add(String(row.tag).trim().toLowerCase());
    }
  }
  return set;
}

/**
 * Cart-level + quantity validation.
 * Min/max quantity are checked against eligible product quantity.
 * If max quantity is set and eligible qty is over the limit, coupon is rejected.
 * customerTags: when set, customer must have at least one matching tag.
 * includeCustomerSegments: stored for app UI; not evaluated here (no Function segment API).
 */
function passesCartConditions(input, conditions, eligibleQuantity, customerTagSet) {
  const minimumSubtotal = Number(conditions.minimumSubtotal) || 0;
  const maximumSubtotal = Number(conditions.maximumSubtotal) || 0;
  const minimumQuantity = Number(conditions.minimumQuantity) || 0;
  const maximumQuantity = Number(conditions.maximumQuantity) || 0;
  const includeCustomers = conditions.includeCustomers || [];
  const customerTags = (conditions.customerTags || [])
    .map((t) => String(t).trim())
    .filter((t) => t && t !== "[]");

  const cartTotalAmount = parseFloat(input.cart.cost.subtotalAmount.amount);

  if (minimumSubtotal > 0 && cartTotalAmount < minimumSubtotal) return false;
  if (maximumSubtotal > 0 && cartTotalAmount > maximumSubtotal) return false;

  // Quantity of eligible products must be within configured range
  if (minimumQuantity > 0 && eligibleQuantity < minimumQuantity) return false;
  if (maximumQuantity > 0 && eligibleQuantity > maximumQuantity) return false;

  if (includeCustomers.length > 0) {
    const customerId = input.cart.buyerIdentity?.customer?.id;
    if (!customerId || !includeCustomers.includes(customerId)) return false;
  }

  if (customerTags.length > 0) {
    const needed = customerTags.map((t) => t.toLowerCase());
    const hasMatch = needed.some((tag) => customerTagSet.has(tag));
    if (!hasMatch) return false;
  }

  return true;
}

function buildDiscountValue(discountType, value) {
  return discountType === "percentage"
    ? { percentage: { value: parseFloat(value) } }
    : { fixedAmount: { amount: parseFloat(value) } };
}

/**
 * Normalize metafield to child rule list (parent children[] or legacy single rule).
 * Supports compact v3 rows: [id, title, ot, dt, value, priority, extra?]
 */
function unpackChildRow(row) {
  if (!row) return null;
  if (!Array.isArray(row)) return row;
  const OFFER = ["product", "order", "bxgy", "shipping"];
  const COND = {
    ms: "minimumSubtotal",
    xs: "maximumSubtotal",
    mq: "minimumQuantity",
    xq: "maximumQuantity",
    v: "vendors",
    xv: "excludeVendors",
    t: "customerTags",
    cu: "includeCustomers",
    ic: "includeCollections",
    xc: "excludeCollections",
    ip: "includeProducts",
    ep: "excludeProducts",
    ce: "countryEligibility",
    cc: "includeCountries",
  };
  const [id, title, ot, dt, value, priority, extra] = row;
  const conditions = {};
  if (extra?.c && typeof extra.c === "object") {
    for (const [k, val] of Object.entries(extra.c)) {
      if (COND[k]) conditions[COND[k]] = val;
    }
  }
  return {
    id,
    title,
    enabled: extra?.e === 0 ? false : true,
    offerType: OFFER[ot] || "product",
    discountType: dt === 1 ? "fixed" : "percentage",
    value,
    priority: priority ?? 10,
    buyQuantity: extra?.bq ?? 1,
    getQuantity: extra?.gq ?? 1,
    includeCollectionIds: extra?.ic || [],
    excludeCollectionIds: extra?.xc || [],
    conditions,
  };
}

function getChildren(configuration) {
  if (Number(configuration.v) === 3 && Array.isArray(configuration.c)) {
    return configuration.c
      .map(unpackChildRow)
      .filter((c) => c && c.enabled !== false);
  }
  if (Array.isArray(configuration.children)) {
    return configuration.children
      .map((row) => (Array.isArray(row) ? unpackChildRow(row) : row))
      .filter((c) => c && c.enabled !== false);
  }
  if (Array.isArray(configuration.rules)) {
    return configuration.rules.filter((c) => c && c.enabled !== false);
  }
  if (
    configuration.offerType ||
    configuration.discountType ||
    configuration.conditions
  ) {
    return [
      {
        id: "legacy",
        enabled: true,
        offerType: configuration.offerType || "product",
        discountType: configuration.discountType,
        value: configuration.value,
        buyQuantity: configuration.buyQuantity ?? 1,
        getQuantity: configuration.getQuantity ?? 1,
        conditions: configuration.conditions || {},
        priority: configuration.priority ?? 10,
        title: configuration.title,
      },
    ];
  }
  return [];
}

function parseJsonSafe(raw) {
  try {
    return JSON.parse(raw || "{}");
  } catch {
    return {};
  }
}

/** Cart Function reads only the small `active` hot-set (instruction-limit safe). */
function getChildrenFromDiscount(discount) {
  const chunkFields = [discount?.active, discount?.metafield, discount?.rules];
  const merged = [];
  const seen = new Set();
  for (const field of chunkFields) {
    if (!field?.value) continue;
    for (const child of getChildren(parseJsonSafe(field.value))) {
      const id = child?.id || JSON.stringify(child);
      if (seen.has(id)) continue;
      seen.add(id);
      merged.push(child);
    }
    // Prefer active; stop after first non-empty source
    if (merged.length) break;
  }
  return merged;
}

function childSpecificity(child) {
  const c = child?.conditions || {};
  let score = 0;
  const bump = (arr) => {
    if (Array.isArray(arr) && arr.length > 0) score += 1;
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
 * Prefer lower priority number, then more-specific rules.
 * Catch-all offers (no conditions) run last so they don't block real rules.
 */
function sortByPriority(children) {
  return [...children].sort((a, b) => {
    const pa = Number(a.priority) || 10;
    const pb = Number(b.priority) || 10;
    if (pa !== pb) return pa - pb;
    return childSpecificity(b) - childSpecificity(a);
  });
}

/** Same ranking as First-strategy pick: specific offers before catch-alls. */
function sortForEvaluation(children) {
  return [...children].sort((a, b) => {
    const sa = childSpecificity(a);
    const sb = childSpecificity(b);
    const aCatchAll = sa === 0;
    const bCatchAll = sb === 0;
    if (aCatchAll !== bCatchAll) return aCatchAll ? 1 : -1;
    const pa = Number(a.priority) || 10;
    const pb = Number(b.priority) || 10;
    if (pa !== pb) return pa - pb;
    return sb - sa;
  });
}

/**
 * Among matching product candidates, prefer specific offers over catch-alls,
 * then respect priority (lower number wins).
 */
function pickProductCandidates(builtList) {
  if (builtList.length <= 1) return builtList.map((b) => b.candidate);
  const ranked = [...builtList].sort((a, b) => {
    const sa = childSpecificity(a.child);
    const sb = childSpecificity(b.child);
    // Specific rules first (even if priority is slightly worse) when catch-all would steal First.
    const aCatchAll = sa === 0;
    const bCatchAll = sb === 0;
    if (aCatchAll !== bCatchAll) return aCatchAll ? 1 : -1;
    const pa = Number(a.child.priority) || 10;
    const pb = Number(b.child.priority) || 10;
    if (pa !== pb) return pa - pb;
    return sb - sa;
  });
  return ranked.map((b) => b.candidate);
}

/**
 * Build one product/order/bxgy candidate from a child rule, or null.
 */
function buildCandidateForChild(input, child, customerTagSet) {
  const offerType = child.offerType || "product";
  const discountType = child.discountType;
  const value = child.value;
  const buyQuantity = child.buyQuantity ?? 1;
  const getQuantity = child.getQuantity ?? 1;
  const raw = child.conditions || {};
  const conditions = {
    ...raw,
    includeCollections:
      (raw.includeCollections && raw.includeCollections.length
        ? raw.includeCollections
        : child.includeCollectionIds) || [],
    excludeCollections:
      (raw.excludeCollections && raw.excludeCollections.length
        ? raw.excludeCollections
        : child.excludeCollectionIds) || [],
  };
  const title = child.title || "";

  if (offerType === "shipping") {
    return null;
  }

  if (offerType !== "bxgy" && !value) {
    return null;
  }

  const eligibleLines = input.cart.lines.filter((line) =>
    isLineEligible(line, conditions),
  );
  const eligibleQuantity = getEligibleQuantity(input.cart.lines, conditions);

  if (eligibleLines.length === 0 || eligibleQuantity === 0) {
    return null;
  }

  if (
    !passesCartConditions(input, conditions, eligibleQuantity, customerTagSet)
  ) {
    return null;
  }

  if (offerType === "order") {
    const excludedCartLineIds = input.cart.lines
      .filter((line) => !isLineEligible(line, conditions))
      .map((line) => line.id);

    const message =
      title ||
      (discountType === "percentage" ? `${value}% OFF ORDER` : "Order Discount");

    return {
      kind: "order",
      candidate: {
        message,
        targets: [
          {
            orderSubtotal: {
              excludedCartLineIds,
            },
          },
        ],
        value: buildDiscountValue(discountType, value),
      },
    };
  }

  if (offerType === "bxgy") {
    const buy = Math.max(1, Number(buyQuantity) || 1);
    const get = Math.max(1, Number(getQuantity) || 1);
    const bundleSize = buy + get;

    const units = [];
    for (const line of eligibleLines) {
      const unitPrice = parseFloat(line.cost.amountPerQuantity.amount);
      for (let i = 0; i < line.quantity; i++) {
        units.push({ lineId: line.id, unitPrice });
      }
    }

    const freeCount = Math.floor(units.length / bundleSize) * get;
    if (freeCount <= 0) {
      return null;
    }

    units.sort((a, b) => a.unitPrice - b.unitPrice);
    const freeUnits = units.slice(0, freeCount);

    const qtyByLine = {};
    for (const unit of freeUnits) {
      qtyByLine[unit.lineId] = (qtyByLine[unit.lineId] || 0) + 1;
    }

    const getValue = value || 100;
    const getDiscountType = discountType || "percentage";
    const targets = [];
    for (const lineId of Object.keys(qtyByLine)) {
      targets.push({
        cartLine: {
          id: lineId,
          quantity: qtyByLine[lineId],
        },
      });
    }

    return {
      kind: "product",
      candidate: {
        message: title || `Buy ${buy} Get ${get}`,
        targets,
        value: buildDiscountValue(getDiscountType, getValue),
      },
    };
  }

  // Amount off products (default)
  const targets = eligibleLines.map((line) => ({
    cartLine: {
      id: line.id,
    },
  }));

  if (targets.length === 0) {
    return null;
  }

  const message =
    title ||
    (discountType === "percentage" ? `${value}% OFF` : "Discount Applied");

  return {
    kind: "product",
    candidate: {
      message,
      targets,
      value: buildDiscountValue(discountType, value),
    },
  };
}

/**
 * @param {RunInput} input
 * @returns {FunctionRunResult}
 */
export function cartLinesDiscountsGenerateRun(input) {
  const EMPTY = { operations: [] };

  if (!input.cart.lines.length) {
    return EMPTY;
  }

  // Rank before evaluating so First-strategy can short-circuit (500+ children
  // otherwise blow the Function instruction limit and apply nothing).
  const children = sortForEvaluation(getChildrenFromDiscount(input?.discount));
  if (children.length === 0) {
    return EMPTY;
  }

  const customerTagSet = getCustomerTagSet(input);
  let productCandidate = null;
  let orderCandidate = null;
  // Hard cap — enough for ranking, cheap enough for JS WASM
  const maxEval = Math.min(children.length, 80);

  for (let i = 0; i < maxEval; i += 1) {
    if (productCandidate && orderCandidate) break;
    const child = children[i];
    try {
      const built = buildCandidateForChild(input, child, customerTagSet);
      if (!built) continue;
      if (built.kind === "order") {
        if (!orderCandidate) orderCandidate = built.candidate;
      } else if (!productCandidate) {
        productCandidate = built.candidate;
      }
    } catch (error) {
      console.error(
        "Child discount failed:",
        child?.id || child?.title || "unknown",
        error?.message || error,
      );
    }
  }

  // Fallback: if ranked slice had no match, try catch-all offers only
  if (!productCandidate || !orderCandidate) {
    for (const child of children) {
      if (productCandidate && orderCandidate) break;
      if (childSpecificity(child) !== 0) continue;
      try {
        const built = buildCandidateForChild(input, child, customerTagSet);
        if (!built) continue;
        if (built.kind === "order") {
          if (!orderCandidate) orderCandidate = built.candidate;
        } else if (!productCandidate) {
          productCandidate = built.candidate;
        }
      } catch {
        /* ignore */
      }
    }
  }

  const operations = [];

  if (productCandidate) {
    operations.push({
      productDiscountsAdd: {
        candidates: [productCandidate],
        selectionStrategy: ProductDiscountSelectionStrategy.First,
      },
    });
  }

  if (orderCandidate) {
    operations.push({
      orderDiscountsAdd: {
        candidates: [orderCandidate],
        selectionStrategy: OrderDiscountSelectionStrategy.First,
      },
    });
  }

  if (operations.length === 0) {
    return EMPTY;
  }

  return { operations };
}
