/** Attach rules from metafield onto a standalone (non-parent) discount list row. */
export function enrichStandaloneDiscount(discount) {
  let parsed = {};
  try {
    parsed = JSON.parse(discount.metafieldValue || "{}");
  } catch {
    parsed = {};
  }
  const rule =
    parsed.offerType || parsed.discountType
      ? parsed
      : Array.isArray(parsed.children) && parsed.children[0]
        ? parsed.children[0]
        : parsed;
  const conditions = rule.conditions || {};
  return {
    ...discount,
    isChild: false,
    offerType: rule.offerType || discount.offerType,
    discountType: rule.discountType,
    value: rule.value,
    buyQuantity: rule.buyQuantity ?? 1,
    getQuantity: rule.getQuantity ?? 1,
    priority: rule.priority ?? 10,
    conditions,
    enabled: String(discount.status || "").toUpperCase() === "ACTIVE",
  };
}

/** Common ISO country codes for free-shipping destination selection */
export const SHIPPING_COUNTRIES = [
  { code: "US", name: "United States" },
  { code: "CA", name: "Canada" },
  { code: "GB", name: "United Kingdom" },
  { code: "AU", name: "Australia" },
  { code: "NZ", name: "New Zealand" },
  { code: "IE", name: "Ireland" },
  { code: "DE", name: "Germany" },
  { code: "FR", name: "France" },
  { code: "IT", name: "Italy" },
  { code: "ES", name: "Spain" },
  { code: "NL", name: "Netherlands" },
  { code: "BE", name: "Belgium" },
  { code: "AT", name: "Austria" },
  { code: "CH", name: "Switzerland" },
  { code: "SE", name: "Sweden" },
  { code: "NO", name: "Norway" },
  { code: "DK", name: "Denmark" },
  { code: "FI", name: "Finland" },
  { code: "PL", name: "Poland" },
  { code: "PT", name: "Portugal" },
  { code: "IN", name: "India" },
  { code: "JP", name: "Japan" },
  { code: "KR", name: "South Korea" },
  { code: "SG", name: "Singapore" },
  { code: "HK", name: "Hong Kong" },
  { code: "AE", name: "United Arab Emirates" },
  { code: "SA", name: "Saudi Arabia" },
  { code: "MX", name: "Mexico" },
  { code: "BR", name: "Brazil" },
  { code: "AR", name: "Argentina" },
  { code: "CL", name: "Chile" },
  { code: "ZA", name: "South Africa" },
  { code: "PH", name: "Philippines" },
  { code: "MY", name: "Malaysia" },
  { code: "TH", name: "Thailand" },
  { code: "ID", name: "Indonesia" },
  { code: "VN", name: "Vietnam" },
  { code: "IL", name: "Israel" },
  { code: "TR", name: "Turkey" },
  { code: "EG", name: "Egypt" },
  { code: "CN", name: "China" },
  { code: "TW", name: "Taiwan" },
  { code: "GR", name: "Greece" },
  { code: "CZ", name: "Czechia" },
  { code: "HU", name: "Hungary" },
  { code: "RO", name: "Romania" },
  { code: "BG", name: "Bulgaria" },
  { code: "HR", name: "Croatia" },
  { code: "SK", name: "Slovakia" },
  { code: "SI", name: "Slovenia" },
  { code: "LT", name: "Lithuania" },
  { code: "LV", name: "Latvia" },
  { code: "EE", name: "Estonia" },
  { code: "LU", name: "Luxembourg" },
  { code: "IS", name: "Iceland" },
  { code: "MT", name: "Malta" },
  { code: "CY", name: "Cyprus" },
  { code: "CO", name: "Colombia" },
  { code: "PE", name: "Peru" },
  { code: "NG", name: "Nigeria" },
  { code: "KE", name: "Kenya" },
  { code: "PK", name: "Pakistan" },
  { code: "BD", name: "Bangladesh" },
  { code: "LK", name: "Sri Lanka" },
  { code: "QA", name: "Qatar" },
  { code: "KW", name: "Kuwait" },
  { code: "BH", name: "Bahrain" },
  { code: "OM", name: "Oman" },
  { code: "JO", name: "Jordan" },
  { code: "LB", name: "Lebanon" },
];

export function parseCsv(raw) {
  return String(raw || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function parseJsonArray(raw) {
  try {
    const parsedJson = JSON.parse(String(raw || "[]"));
    return Array.isArray(parsedJson) ? parsedJson.filter(Boolean) : [];
  } catch {
    return [];
  }
}

export function parseCsvOrJsonArray(raw) {
  const str = String(raw ?? "").trim();
  if (!str || str === "[]") return [];
  try {
    const parsed = JSON.parse(str);
    if (Array.isArray(parsed)) {
      return parsed
        .map((v) => String(v ?? "").trim())
        .filter((v) => v && v !== "[]");
    }
  } catch {
    // fall through to CSV
  }
  return parseCsv(raw).filter((v) => v && v !== "[]");
}

export function parseSegmentList(raw) {
  try {
    const parsed = JSON.parse(String(raw || "[]"));
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((seg) => {
        if (typeof seg === "string") {
          return { id: seg, name: seg };
        }
        if (seg && (seg.id || seg.name)) {
          return {
            id: String(seg.id || seg.name),
            name: String(seg.name || seg.id),
          };
        }
        return null;
      })
      .filter(Boolean);
  } catch {
    return parseCsv(raw).map((name) => ({ id: name, name }));
  }
}

export function parseNumber(raw) {
  const n = Number(raw);
  return Number.isFinite(n) ? n : 0;
}

export const DISCOUNT_CLASSES_BY_OFFER = {
  product: ["PRODUCT"],
  order: ["ORDER"],
  shipping: ["SHIPPING"],
  bxgy: ["PRODUCT"],
};

export function discountClassesForOffer(offerType) {
  return DISCOUNT_CLASSES_BY_OFFER[offerType] || ["PRODUCT"];
}

export function scheduleFromConditions(conditions) {
  const startsAt = conditions?.startDate
    ? new Date(`${conditions.startDate}T00:00:00`).toISOString()
    : new Date().toISOString();
  const endsAt = conditions?.endDate
    ? new Date(`${conditions.endDate}T23:59:59`).toISOString()
    : null;
  return { startsAt, endsAt };
}

/**
 * Build migration.rules JSON from form fields.
 * @param {FormData} formData
 * @param {{ includeCollectionProductIds: string[], excludeCollectionProductIds: string[] }} collectionProducts
 */
export function buildRulesFromFormData(formData, collectionProducts) {
  const offerType = String(formData.get("offerType") || "product");
  const discountType = formData.get("discountType");
  const value = formData.get("value");
  const includeCollections = parseJsonArray(formData.get("includeCollections"));
  const excludeCollections = parseJsonArray(formData.get("excludeCollections"));
  const selectedTags = parseCsvOrJsonArray(formData.get("customerTags"));
  const selectedSegments = parseSegmentList(formData.get("customerSegments"));
  const { includeCollectionProductIds, excludeCollectionProductIds } =
    collectionProducts;

  return {
    offerType,
    discountType,
    value: parseFloat(value),
    buyQuantity: Math.max(1, parseNumber(formData.get("buyQuantity")) || 1),
    getQuantity: Math.max(1, parseNumber(formData.get("getQuantity")) || 1),
    includeCollectionIds: includeCollections,
    excludeCollectionIds: excludeCollections,
    customerTagsUnion: selectedTags,
    conditions: {
      includeProducts: parseJsonArray(formData.get("includeProducts")),
      excludeProducts: parseJsonArray(formData.get("excludeProducts")),
      includeCollections,
      excludeCollections,
      includeCollectionProductIds,
      excludeCollectionProductIds,
      vendors: parseCsv(formData.get("vendors")),
      excludeVendors: parseCsv(formData.get("excludeVendors")),
      customerTags: selectedTags,
      customerSegments: selectedSegments,
      includeCustomers: parseJsonArray(formData.get("includeCustomers")),
      countryEligibility: String(formData.get("countryEligibility") || "all"),
      includeCountries: parseJsonArray(formData.get("includeCountries")),
      minimumSubtotal: parseNumber(formData.get("minimumSubtotal")),
      maximumSubtotal: parseNumber(formData.get("maximumSubtotal")),
      minimumQuantity: parseNumber(formData.get("minimumQuantity")),
      maximumQuantity: parseNumber(formData.get("maximumQuantity")),
      usageLimitPerCoupon: parseNumber(formData.get("usageLimitPerCoupon")),
      usageLimitPerUser: parseNumber(formData.get("usageLimitPerUser")),
      startDate: String(formData.get("startDate") || ""),
      endDate: String(formData.get("endDate") || ""),
    },
  };
}
