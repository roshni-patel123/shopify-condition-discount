import {
  DeliveryDiscountSelectionStrategy,
  DiscountClass,
} from "../generated/api";

/**
 * @typedef {import("../generated/api").DeliveryInput} RunInput
 * @typedef {import("../generated/api").CartDeliveryOptionsDiscountsGenerateRunResult} CartDeliveryOptionsDiscountsGenerateRunResult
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

/**
 * Validate shipping destination countries when configured.
 */
function passesCountryConditions(deliveryGroup, conditions) {
  const countryEligibility = conditions.countryEligibility || "all";
  const includeCountries = conditions.includeCountries || [];

  if (countryEligibility !== "selected" || includeCountries.length === 0) {
    return true;
  }

  const countryCode = deliveryGroup?.deliveryAddress?.countryCode;
  if (!countryCode) {
    return false;
  }

  return includeCountries.includes(String(countryCode));
}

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
        // Delivery target only runs for SHIPPING-class discounts; legacy
        // metafields may omit offerType — treat as shipping.
        offerType: configuration.offerType || "shipping",
        discountType: configuration.discountType || "percentage",
        value: configuration.value ?? 100,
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
    if (merged.length) break;
  }
  return merged;
}

/**
 * @param {RunInput} input
 * @returns {CartDeliveryOptionsDiscountsGenerateRunResult}
 */
export function cartDeliveryOptionsDiscountsGenerateRun(input) {
  const EMPTY = { operations: [] };

  const firstDeliveryGroup = input.cart.deliveryGroups[0];
  if (!firstDeliveryGroup) {
    return EMPTY;
  }

  const hasShippingDiscountClass = input.discount.discountClasses.includes(
    DiscountClass.Shipping,
  );
  if (!hasShippingDiscountClass) {
    return EMPTY;
  }

  const configuration = parseJsonSafe(
    input?.discount?.active?.value ?? input?.discount?.rules?.value,
  );
  let children = getChildrenFromDiscount(input?.discount).filter((child) => {
    const offerType = child.offerType || "product";
    // Parent shipping children, or legacy SHIPPING-class discount without offerType
    if (offerType === "shipping") return true;
    if (!configuration.offerType && !configuration.children && !configuration.rules) {
      return true;
    }
    return false;
  });

  children = [...children].sort(
    (a, b) => (Number(a.priority) || 10) - (Number(b.priority) || 10),
  );

  if (children.length === 0) {
    return EMPTY;
  }

  const customerTagSet = getCustomerTagSet(input);
  const candidates = [];

  for (const child of children) {
    const discountType = child.discountType || "percentage";
    const value = child.value ?? 100;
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

    let eligibleQuantity = 0;
    const eligibleLines = [];
    for (const line of input.cart.lines) {
      if (isLineEligible(line, conditions)) {
        eligibleLines.push(line);
        eligibleQuantity += Number(line.quantity) || 0;
      }
    }

    if (input.cart.lines.length > 0 && eligibleLines.length === 0) {
      continue;
    }

    if (
      !passesCartConditions(
        input,
        conditions,
        eligibleQuantity,
        customerTagSet,
      )
    ) {
      continue;
    }

    if (!passesCountryConditions(firstDeliveryGroup, conditions)) {
      continue;
    }

    const shippingOff =
      discountType === "percentage"
        ? { percentage: { value: parseFloat(value) || 100 } }
        : { fixedAmount: { amount: parseFloat(value) || 0 } };

    candidates.push({
      message: child.title || "FREE DELIVERY",
      targets: [
        {
          deliveryGroup: {
            id: firstDeliveryGroup.id,
          },
        },
      ],
      value: shippingOff,
    });
  }

  if (candidates.length === 0) {
    return EMPTY;
  }

  return {
    operations: [
      {
        deliveryDiscountsAdd: {
          candidates,
          selectionStrategy: DeliveryDiscountSelectionStrategy.All,
        },
      },
    ],
  };
}
