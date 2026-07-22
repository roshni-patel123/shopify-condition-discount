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

function passesCartConditions(input, conditions, eligibleQuantity) {
  const minimumSubtotal = Number(conditions.minimumSubtotal) || 0;
  const maximumSubtotal = Number(conditions.maximumSubtotal) || 0;
  const minimumQuantity = Number(conditions.minimumQuantity) || 0;
  const maximumQuantity = Number(conditions.maximumQuantity) || 0;
  const includeCustomers = conditions.includeCustomers || [];

  const cartTotalAmount = parseFloat(input.cart.cost.subtotalAmount.amount);

  if (minimumSubtotal > 0 && cartTotalAmount < minimumSubtotal) return false;
  if (maximumSubtotal > 0 && cartTotalAmount > maximumSubtotal) return false;
  if (minimumQuantity > 0 && eligibleQuantity < minimumQuantity) return false;
  if (maximumQuantity > 0 && eligibleQuantity > maximumQuantity) return false;

  if (includeCustomers.length > 0) {
    const customerId = input.cart.buyerIdentity?.customer?.id;
    if (!customerId || !includeCustomers.includes(customerId)) return false;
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

  const configuration = JSON.parse(
    input?.discount?.metafield?.value ?? "{}",
  );

  const {
    offerType = "product",
    discountType = "percentage",
    value = 100,
    conditions = {},
  } = configuration;

  // Only apply when this discount is configured as free shipping
  // (legacy discounts with SHIPPING class and no offerType still work)
  if (offerType !== "shipping" && configuration.offerType) {
    return EMPTY;
  }

  let eligibleQuantity = 0;
  const eligibleLines = [];
  for (const line of input.cart.lines) {
    if (isLineEligible(line, conditions)) {
      eligibleLines.push(line);
      eligibleQuantity += Number(line.quantity) || 0;
    }
  }

  if (input.cart.lines.length > 0 && eligibleLines.length === 0) {
    return EMPTY;
  }

  if (!passesCartConditions(input, conditions, eligibleQuantity)) {
    return EMPTY;
  }

  if (!passesCountryConditions(firstDeliveryGroup, conditions)) {
    return EMPTY;
  }

  const shippingOff =
    discountType === "percentage"
      ? { percentage: { value: parseFloat(value) || 100 } }
      : { fixedAmount: { amount: parseFloat(value) || 0 } };

  return {
    operations: [
      {
        deliveryDiscountsAdd: {
          candidates: [
            {
              message: "FREE DELIVERY",
              targets: [
                {
                  deliveryGroup: {
                    id: firstDeliveryGroup.id,
                  },
                },
              ],
              value: shippingOff,
            },
          ],
          selectionStrategy: DeliveryDiscountSelectionStrategy.All,
        },
      },
    ],
  };
}
