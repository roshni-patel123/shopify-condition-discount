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
 * Cart-level + quantity validation.
 * Min/max quantity are checked against eligible product quantity.
 * If max quantity is set and eligible qty is over the limit, coupon is rejected.
 */
function passesCartConditions(input, conditions, eligibleQuantity) {
  const minimumSubtotal = Number(conditions.minimumSubtotal) || 0;
  const maximumSubtotal = Number(conditions.maximumSubtotal) || 0;
  const minimumQuantity = Number(conditions.minimumQuantity) || 0;
  const maximumQuantity = Number(conditions.maximumQuantity) || 0;
  const includeCustomers = conditions.includeCustomers || [];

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

  return true;
}

function buildDiscountValue(discountType, value) {
  return discountType === "percentage"
    ? { percentage: { value: parseFloat(value) } }
    : { fixedAmount: { amount: parseFloat(value) } };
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

  const configuration = JSON.parse(
    input?.discount?.metafield?.value ?? "{}"
  );

  const {
    offerType = "product",
    discountType,
    value,
    buyQuantity = 1,
    getQuantity = 1,
    conditions = {},
  } = configuration;

  if (offerType === "shipping") {
    return EMPTY;
  }

  if (offerType !== "bxgy" && !value) {
    return EMPTY;
  }

  const eligibleLines = input.cart.lines.filter((line) =>
    isLineEligible(line, conditions),
  );
  const eligibleQuantity = getEligibleQuantity(input.cart.lines, conditions);

  if (eligibleLines.length === 0 || eligibleQuantity === 0) {
    return EMPTY;
  }

  // Validate ALL conditions including min/max quantity on eligible products
  if (!passesCartConditions(input, conditions, eligibleQuantity)) {
    return EMPTY;
  }

  // ── Amount off order ──
  if (offerType === "order") {
    const excludedCartLineIds = input.cart.lines
      .filter((line) => !isLineEligible(line, conditions))
      .map((line) => line.id);

    const message =
      discountType === "percentage" ? `${value}% OFF ORDER` : "Order Discount";

    return {
      operations: [
        {
          orderDiscountsAdd: {
            candidates: [
              {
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
            ],
            selectionStrategy: OrderDiscountSelectionStrategy.First,
          },
        },
      ],
    };
  }

  // ── Buy X Get Y ──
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
      return EMPTY;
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
      operations: [
        {
          productDiscountsAdd: {
            candidates: [
              {
                message: `Buy ${buy} Get ${get}`,
                targets,
                value: buildDiscountValue(getDiscountType, getValue),
              },
            ],
            selectionStrategy: ProductDiscountSelectionStrategy.First,
          },
        },
      ],
    };
  }

  // ── Amount off products (default) ──
  // Quantity already validated above — discount all eligible units
  const targets = eligibleLines.map((line) => ({
    cartLine: {
      id: line.id,
    },
  }));

  if (targets.length === 0) {
    return EMPTY;
  }

  const message =
    discountType === "percentage" ? `${value}% OFF` : "Discount Applied";

  return {
    operations: [
      {
        productDiscountsAdd: {
          candidates: [
            {
              message,
              targets,
              value: buildDiscountValue(discountType, value),
            },
          ],
          selectionStrategy: ProductDiscountSelectionStrategy.First,
        },
      },
    ],
  };
}
