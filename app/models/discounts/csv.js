/**
 * CSV import/export helpers for automatic + code discounts.
 * Multi-value cells use commas.
 * Product/collection/customer/segment IDs are exported as full Shopify GIDs
 * (gid://shopify/Product/123) so Excel does not corrupt long numbers.
 * Bare numeric ids are still accepted on import and expanded to GIDs.
 */

export const DISCOUNT_CSV_HEADERS = [
  "classType",
  "title",
  "code",
  "offerType",
  "discountType",
  "value",
  "buyQuantity",
  "getQuantity",
  "priority",
  "functionId",
  "includeProducts",
  "excludeProducts",
  "includeCollections",
  "excludeCollections",
  "vendors",
  "excludeVendors",
  "customerEligibility",
  "includeCustomers",
  "customerTags",
  "customerSegments",
  "countryEligibility",
  "includeCountries",
  "minimumSubtotal",
  "maximumSubtotal",
  "minimumQuantity",
  "maximumQuantity",
  "usageLimitPerCoupon",
  "usageLimitPerUser",
  "startDate",
  "endDate",
  "id",
  "status",
];

/** Sample rows for "Download sample CSV" (create-only import examples). */
export const SAMPLE_CSV_ROWS = [
  {
    classType: "automatic",
    title: "Sample 10% product off",
    code: "",
    offerType: "product",
    discountType: "percentage",
    value: "10",
    buyQuantity: "1",
    getQuantity: "1",
    priority: "10",
    functionId: "",
    includeProducts: "gid://shopify/Product/9398263513307",
    excludeProducts: "",
    includeCollections: "",
    excludeCollections: "",
    vendors: "",
    excludeVendors: "",
    customerEligibility: "all",
    includeCustomers: "",
    customerTags: "",
    customerSegments: "",
    countryEligibility: "all",
    includeCountries: "",
    minimumSubtotal: "0",
    maximumSubtotal: "0",
    minimumQuantity: "0",
    maximumQuantity: "0",
    usageLimitPerCoupon: "0",
    usageLimitPerUser: "0",
    startDate: "",
    endDate: "",
    id: "",
    status: "",
  },
  {
    classType: "code",
    title: "Sample SAVE15 code",
    code: "SAVE15",
    offerType: "product",
    discountType: "percentage",
    value: "15",
    buyQuantity: "1",
    getQuantity: "1",
    priority: "10",
    functionId: "",
    includeProducts:
      "gid://shopify/Product/9398263513307,gid://shopify/Product/9398266000000",
    excludeProducts: "",
    includeCollections: "",
    excludeCollections: "",
    vendors: "",
    excludeVendors: "",
    customerEligibility: "all",
    includeCustomers: "",
    customerTags: "vip,wholesale",
    customerSegments: "",
    countryEligibility: "all",
    includeCountries: "",
    minimumSubtotal: "50",
    maximumSubtotal: "0",
    minimumQuantity: "0",
    maximumQuantity: "0",
    usageLimitPerCoupon: "100",
    usageLimitPerUser: "1",
    startDate: "",
    endDate: "",
    id: "",
    status: "",
  },
  {
    classType: "automatic",
    title: "Sample free shipping",
    code: "",
    offerType: "shipping",
    discountType: "percentage",
    value: "100",
    buyQuantity: "1",
    getQuantity: "1",
    priority: "10",
    functionId: "",
    includeProducts: "",
    excludeProducts: "",
    includeCollections: "",
    excludeCollections: "",
    vendors: "",
    excludeVendors: "",
    customerEligibility: "all",
    includeCustomers: "",
    customerTags: "",
    customerSegments: "",
    countryEligibility: "selected",
    includeCountries: "US,CA",
    minimumSubtotal: "0",
    maximumSubtotal: "0",
    minimumQuantity: "0",
    maximumQuantity: "0",
    usageLimitPerCoupon: "0",
    usageLimitPerUser: "0",
    startDate: "",
    endDate: "",
    id: "",
    status: "",
  },
  {
    classType: "automatic",
    title: "Sample Buy 1 Get 1",
    code: "",
    offerType: "bxgy",
    discountType: "percentage",
    value: "100",
    buyQuantity: "1",
    getQuantity: "1",
    priority: "10",
    functionId: "",
    includeProducts: "",
    excludeProducts: "",
    includeCollections: "",
    excludeCollections: "",
    vendors: "",
    excludeVendors: "",
    customerEligibility: "all",
    includeCustomers: "",
    customerTags: "",
    customerSegments: "",
    countryEligibility: "all",
    includeCountries: "",
    minimumSubtotal: "0",
    maximumSubtotal: "0",
    minimumQuantity: "0",
    maximumQuantity: "0",
    usageLimitPerCoupon: "0",
    usageLimitPerUser: "0",
    startDate: "",
    endDate: "",
    id: "",
    status: "",
  },
];

function escapeCsvCell(value) {
  const str = value == null ? "" : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function rowsToCsv(rows, headers = DISCOUNT_CSV_HEADERS) {
  const lines = [headers.map(escapeCsvCell).join(",")];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCsvCell(row[h] ?? "")).join(","));
  }
  // UTF-8 BOM helps Excel open the file with correct encoding
  return `\uFEFF${lines.join("\n")}\n`;
}

export function getSampleCsv() {
  return rowsToCsv(SAMPLE_CSV_ROWS);
}

/** Split a CSV line into cells (handles quoted commas). */
function splitCsvLine(line) {
  const cells = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      cells.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current);
  return cells;
}

/**
 * Parse discount CSV text into row objects.
 * @returns {{ headers: string[], rows: Record<string, string>[] }}
 */
export function parseDiscountCsv(text) {
  const normalized = String(text || "")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .trim();
  if (!normalized) {
    return { headers: [], rows: [] };
  }

  const lines = normalized.split("\n").filter((l) => l.trim().length > 0);
  if (!lines.length) {
    return { headers: [], rows: [] };
  }

  const headers = splitCsvLine(lines[0]).map((h) => h.trim());
  const rows = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cells = splitCsvLine(lines[i]);
    const row = {};
    headers.forEach((header, idx) => {
      row[header] =
        cells[idx] != null ? cleanCell(String(cells[idx]).trim()) : "";
    });
    rows.push(row);
  }
  return { headers, rows };
}

function joinList(list) {
  if (!Array.isArray(list) || !list.length) return "";
  return list
    .map((item) => {
      if (item == null) return "";
      if (typeof item === "string") return item;
      if (item.id) return String(item.id);
      return String(item);
    })
    .filter(Boolean)
    .join(",");
}

/**
 * Extract bare id from a Shopify GID or pass through raw id.
 * gid://shopify/Product/9398263513307 → 9398263513307
 */
export function fromShopifyGid(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const match = raw.match(/gid:\/\/shopify\/[^/]+\/(.+)$/i);
  if (match) return match[1];
  return raw.replace(/^\/+/, "");
}

/**
 * Build full Shopify GID. Accepts bare id or existing GID.
 * 9398263513307 + Product → gid://shopify/Product/9398263513307
 */
export function toShopifyGid(value, resourceType) {
  const raw = String(value || "").trim();
  if (!raw || !resourceType) return "";
  if (/^gid:\/\/shopify\//i.test(raw)) return raw;
  const id = fromShopifyGid(raw);
  if (!id) return "";
  return `gid://shopify/${resourceType}/${id}`;
}

/** Join full Shopify GIDs with commas (Excel-safe — not treated as numbers). */
function joinGids(list, resourceType) {
  if (!Array.isArray(list) || !list.length) return "";
  return list
    .map((item) => {
      if (item == null) return "";
      const raw =
        typeof item === "object" && item.id != null ? item.id : item;
      return toShopifyGid(raw, resourceType);
    })
    .filter(Boolean)
    .join(",");
}

function segmentsToCell(segments) {
  if (!Array.isArray(segments) || !segments.length) return "";
  return segments
    .map((s) => {
      const raw = typeof s === "string" ? s : s?.id || s?.name || "";
      return toShopifyGid(raw, "Segment");
    })
    .filter(Boolean)
    .join(",");
}

/**
 * Map a list-row discount (loader) to an export CSV row.
 * Resource ids are full GIDs separated by commas, e.g.
 * gid://shopify/Product/9398264561883,gid://shopify/Product/9398267347163
 */
export function discountToExportRow(discount) {
  const conditions = discount.conditions || {};
  const isCode = discount.__typename === "DiscountCodeApp";
  const code =
    discount.codes?.nodes?.[0]?.code ||
    discount.code ||
    "";

  return {
    classType: isCode ? "code" : "automatic",
    title: discount.title || "",
    code,
    offerType: discount.offerType || "product",
    discountType: discount.discountType || "percentage",
    value: discount.value != null ? String(discount.value) : "",
    buyQuantity: String(discount.buyQuantity ?? 1),
    getQuantity: String(discount.getQuantity ?? 1),
    priority: String(discount.priority ?? 10),
    functionId: discount.appDiscountType?.functionId || "",
    includeProducts: joinGids(conditions.includeProducts, "Product"),
    excludeProducts: joinGids(conditions.excludeProducts, "Product"),
    includeCollections: joinGids(
      conditions.includeCollections || discount.includeCollectionIds,
      "Collection",
    ),
    excludeCollections: joinGids(
      conditions.excludeCollections || discount.excludeCollectionIds,
      "Collection",
    ),
    vendors: joinList(conditions.vendors),
    excludeVendors: joinList(conditions.excludeVendors),
    customerEligibility:
      Array.isArray(conditions.includeCustomers) &&
      conditions.includeCustomers.length > 0
        ? "specific"
        : "all",
    includeCustomers: joinGids(conditions.includeCustomers, "Customer"),
    customerTags: joinList(conditions.customerTags),
    customerSegments: segmentsToCell(conditions.customerSegments),
    countryEligibility: conditions.countryEligibility || "all",
    includeCountries: joinList(conditions.includeCountries),
    minimumSubtotal: String(conditions.minimumSubtotal ?? 0),
    maximumSubtotal: String(conditions.maximumSubtotal ?? 0),
    minimumQuantity: String(conditions.minimumQuantity ?? 0),
    maximumQuantity: String(conditions.maximumQuantity ?? 0),
    usageLimitPerCoupon: String(conditions.usageLimitPerCoupon ?? 0),
    usageLimitPerUser: String(conditions.usageLimitPerUser ?? 0),
    startDate: conditions.startDate || "",
    endDate: conditions.endDate || "",
    id: discount.id || "",
    status: discount.status || "",
  };
}

/** Clean Excel formula / apostrophe wrappers from a cell. */
function cleanCell(raw) {
  let text = String(raw || "").trim();
  // ="value" or =\"value\"
  const excelFormula = text.match(/^="(.*)"$/s);
  if (excelFormula) text = excelFormula[1].replace(/""/g, '"');
  if (text.startsWith("'")) text = text.slice(1);
  return text.trim();
}

/** Split multi-value cell on commas (preferred) or pipes (legacy). */
function splitMulti(raw) {
  return cleanCell(raw)
    .split(/[,|]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Multi cell → JSON array of full GIDs. */
function multiToGidJsonArray(raw, resourceType) {
  const parts = splitMulti(raw)
    .map((part) => toShopifyGid(part, resourceType))
    .filter(Boolean);
  return JSON.stringify(parts);
}

/** Multi cell → JSON string array (tags / countries — not Shopify GIDs). */
function multiToJsonArray(raw) {
  return JSON.stringify(splitMulti(raw));
}

function multiToCsvList(raw) {
  return splitMulti(raw).join(",");
}

function normalizeSegmentList(raw) {
  const text = String(raw || "").trim();
  if (!text) return "[]";

  if (text.startsWith("[")) {
    try {
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed)) return "[]";
      return JSON.stringify(
        parsed
          .map((seg) => {
            const idRaw =
              typeof seg === "string" ? seg : seg?.id || seg?.name || "";
            const gid = toShopifyGid(idRaw, "Segment");
            if (!gid) return null;
            const name =
              typeof seg === "string"
                ? fromShopifyGid(seg)
                : String(seg.name || fromShopifyGid(seg.id) || gid);
            return { id: gid, name };
          })
          .filter(Boolean),
      );
    } catch {
      return "[]";
    }
  }

  return JSON.stringify(
    splitMulti(text)
      .map((id) => {
        const gid = toShopifyGid(id, "Segment");
        return { id: gid, name: fromShopifyGid(id) || gid };
      })
      .filter((s) => s.id),
  );
}

/**
 * Normalize an import CSV row into FormData-compatible field values.
 * Bare ids become gid://shopify/Product|Collection|Customer|Segment/...
 * Full GIDs are kept as-is.
 * @returns {{ ok: true, fields: Record<string, string> } | { ok: false, error: string }}
 */
export function rowToCreatePayload(row, rowNumber = 0) {
  const classType = String(row.classType || "")
    .trim()
    .toLowerCase();
  if (classType !== "automatic" && classType !== "code") {
    return {
      ok: false,
      error: `Row ${rowNumber}: classType must be "automatic" or "code".`,
    };
  }

  const title = String(row.title || "").trim();
  if (!title) {
    return { ok: false, error: `Row ${rowNumber}: title is required.` };
  }

  const offerType = String(row.offerType || "product").trim().toLowerCase();
  if (!["product", "order", "shipping", "bxgy"].includes(offerType)) {
    return {
      ok: false,
      error: `Row ${rowNumber}: offerType must be product, order, shipping, or bxgy.`,
    };
  }

  let discountType = String(row.discountType || "percentage")
    .trim()
    .toLowerCase();
  let value = String(row.value ?? "").trim();
  if (offerType === "shipping") {
    discountType = "percentage";
    value = value || "100";
  }
  if (!discountType || !value) {
    return {
      ok: false,
      error: `Row ${rowNumber}: discountType and value are required.`,
    };
  }

  const code = String(row.code || "").trim();
  if (classType === "code" && !code) {
    return {
      ok: false,
      error: `Row ${rowNumber}: code is required when classType is "code".`,
    };
  }

  const customerEligibility =
    String(row.customerEligibility || "all").trim().toLowerCase() === "specific"
      ? "specific"
      : "all";
  const countryEligibility =
    String(row.countryEligibility || "all").trim().toLowerCase() === "selected"
      ? "selected"
      : "all";

  const fields = {
    classType,
    title,
    code,
    offerType,
    discountType,
    value,
    buyQuantity: String(row.buyQuantity || "1"),
    getQuantity: String(row.getQuantity || "1"),
    priority: String(row.priority || "10"),
    functionId: String(row.functionId || "").trim(),
    includeProducts: multiToGidJsonArray(row.includeProducts, "Product"),
    excludeProducts: multiToGidJsonArray(row.excludeProducts, "Product"),
    includeCollections: multiToGidJsonArray(row.includeCollections, "Collection"),
    excludeCollections: multiToGidJsonArray(row.excludeCollections, "Collection"),
    vendors: multiToCsvList(row.vendors),
    excludeVendors: multiToCsvList(row.excludeVendors),
    customerEligibility,
    includeCustomers: multiToGidJsonArray(row.includeCustomers, "Customer"),
    customerTags: multiToJsonArray(row.customerTags),
    customerSegments: normalizeSegmentList(row.customerSegments),
    countryEligibility,
    includeCountries: multiToJsonArray(row.includeCountries),
    minimumSubtotal: String(row.minimumSubtotal || "0"),
    maximumSubtotal: String(row.maximumSubtotal || "0"),
    minimumQuantity: String(row.minimumQuantity || "0"),
    maximumQuantity: String(row.maximumQuantity || "0"),
    usageLimitPerCoupon: String(row.usageLimitPerCoupon || "0"),
    usageLimitPerUser: String(row.usageLimitPerUser || "0"),
    startDate: String(row.startDate || "").trim(),
    endDate: String(row.endDate || "").trim(),
  };

  return { ok: true, fields };
}

/** Build FormData from rowToCreatePayload fields. */
export function fieldsToFormData(fields) {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    formData.set(key, value == null ? "" : String(value));
  }
  return formData;
}

export function downloadCsvFile(filename, csvText) {
  if (typeof document === "undefined") return;
  const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
