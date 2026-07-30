import "@shopify/ui-extensions/preact";
import { render } from "preact";
import { useState, useMemo, useEffect, useRef } from "preact/hooks";

const SHIPPING_COUNTRIES = [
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

export default async () => {
  render(<App />, document.body);
};

function App() {
  const {
    applyExtensionMetafieldChange,
    i18n,
    metafieldConfig,
    resetForm,
    loading,

    offerType, setOfferType,
    buyQuantity, setBuyQuantity,
    getQuantity, setGetQuantity,
    discountType, setDiscountType,
    value, setValue,
    countryEligibility, setCountryEligibility,
    includeCountries, setIncludeCountries,
    includeProducts, setIncludeProducts,
    excludeProducts, setExcludeProducts,
    includeCollections, setIncludeCollections,
    excludeCollections, setExcludeCollections,
    vendors, setVendors,
    excludeVendors, setExcludeVendors,
    customerTags, setCustomerTags,
    minimumSubtotal, setMinimumSubtotal,
    maximumSubtotal, setMaximumSubtotal,
    minimumQuantity, setMinimumQuantity,
    maximumQuantity, setMaximumQuantity,
    usageLimitPerCoupon, setUsageLimitPerCoupon,
    usageLimitPerUser, setUsageLimitPerUser,
    startDate, setStartDate,
    endDate, setEndDate,

    onSelectResources,
    onBrowseCountries,
  } = useExtensionData();

  if (loading) {
    return <s-text>Loading...</s-text>;
  }

  if (metafieldConfig?.isParent || Array.isArray(metafieldConfig?.children)) {
    return (
      <s-stack gap="base">
        <s-heading>Condition Discount — Parent</s-heading>
        <s-banner tone="info">
          This is a system parent discount that stores many automatic offers.
          Create, edit, activate, and delete child discounts in the Condition
          Discount app — not in this Shopify admin panel.
        </s-banner>
        <s-text>
          Children configured:{" "}
          {Array.isArray(metafieldConfig.children)
            ? metafieldConfig.children.length
            : 0}
        </s-text>
      </s-stack>
    );
  }

  // Serialize all array selections into one string.
  // When this changes, the hidden s-text-field value changes and s-function-settings
  // detects the form is dirty, showing the Save/Update bar.
  const selectionsSerialized = JSON.stringify({
    includeProducts,
    excludeProducts,
    includeCollections,
    excludeCollections,
    includeCountries,
    countryEligibility,
  });

  return (
    <s-function-settings
      onSubmit={event => {
        event.waitUntil?.(applyExtensionMetafieldChange());
      }}
      onReset={resetForm}
    >
      <s-heading>Discount Conditions</s-heading>
      <s-section>
        <s-stack gap="base">
          <s-select
            label="Offer Type"
            name="offerType"
            value={offerType}
            onChange={event => setOfferType(event.currentTarget.value)}
          >
            <s-option value="product">Amount off products</s-option>
            <s-option value="order">Amount off order</s-option>
            <s-option value="shipping">Free shipping</s-option>
            <s-option value="bxgy">Buy X get Y</s-option>
          </s-select>

          {offerType === "bxgy" ? (
            <s-stack direction="inline" gap="base">
              <s-number-field
                label="Customer buys"
                name="buyQuantity"
                value={String(buyQuantity)}
                min={1}
                onChange={event => setBuyQuantity(Number(event.currentTarget.value))}
              />
              <s-number-field
                label="Customer gets"
                name="getQuantity"
                value={String(getQuantity)}
                min={1}
                onChange={event => setGetQuantity(Number(event.currentTarget.value))}
              />
            </s-stack>
          ) : null}

          <s-select
            label="Discount Type"
            name="discountType"
            value={discountType}
            onChange={event => setDiscountType(event.currentTarget.value)}
          >
            <s-option value="percentage">Percentage</s-option>
            <s-option value="fixed_amount">Fixed Amount</s-option>
          </s-select>

          <s-number-field
            label="Discount Value"
            name="value"
            value={String(value)}
            min={0}
            onChange={event => setValue(Number(event.currentTarget.value))}
          />

          {offerType === "shipping" ? (
            <>
              <s-divider />
              <s-select
                label="Countries"
                name="countryEligibility"
                value={countryEligibility}
                onChange={event => {
                  const next = event.currentTarget.value;
                  setCountryEligibility(next);
                  if (next === "all") setIncludeCountries([]);
                }}
              >
                <s-option value="all">All countries</s-option>
                <s-option value="selected">Selected countries</s-option>
              </s-select>
              {countryEligibility === "selected" ? (
                <>
                  <s-stack direction="inline" alignItems="end" gap="base">
                    <s-button onClick={onBrowseCountries}>Browse</s-button>
                    <s-text>{includeCountries.length} selected</s-text>
                  </s-stack>
                  {includeCountries.length > 0 ? (
                    <s-text>
                      {includeCountries
                        .map(
                          (code) =>
                            SHIPPING_COUNTRIES.find((c) => c.code === code)?.name ||
                            code,
                        )
                        .join(", ")}
                    </s-text>
                  ) : (
                    <s-text tone="neutral">
                      No countries selected yet. Use Browse to add some.
                    </s-text>
                  )}
                </>
              ) : null}
            </>
          ) : null}

          <s-divider />

          <s-text><strong>Products &amp; Collections</strong></s-text>

          {/* Hidden sync field — keeps Save bar dirty-detection when resource pickers change */}
          <s-box display="none">
            <s-text-field
              label=""
              name="_selections"
              value={selectionsSerialized}
              defaultValue={JSON.stringify({
                includeProducts: metafieldConfig.conditions.includeProducts,
                excludeProducts: metafieldConfig.conditions.excludeProducts,
                includeCollections: metafieldConfig.conditions.includeCollections,
                excludeCollections: metafieldConfig.conditions.excludeCollections,
                includeCountries: metafieldConfig.conditions.includeCountries || [],
                countryEligibility: metafieldConfig.conditions.countryEligibility || "all",
              })}
              onChange={() => {}}
            />
          </s-box>

          <s-stack direction="inline" alignItems="end" gap="base">
            <s-button onClick={() => onSelectResources('product', includeProducts, setIncludeProducts)}>
              Select Include Products
            </s-button>
            <s-text>{includeProducts.length} selected</s-text>
          </s-stack>

          <s-stack direction="inline" alignItems="end" gap="base">
            <s-button onClick={() => onSelectResources('product', excludeProducts, setExcludeProducts)}>
              Select Exclude Products
            </s-button>
            <s-text>{excludeProducts.length} selected</s-text>
          </s-stack>

          <s-stack direction="inline" alignItems="end" gap="base">
            <s-button onClick={() => onSelectResources('collection', includeCollections, setIncludeCollections)}>
              Select Include Collections
            </s-button>
            <s-text>{includeCollections.length} selected</s-text>
          </s-stack>

          <s-stack direction="inline" alignItems="end" gap="base">
            <s-button onClick={() => onSelectResources('collection', excludeCollections, setExcludeCollections)}>
              Select Exclude Collections
            </s-button>
            <s-text>{excludeCollections.length} selected</s-text>
          </s-stack>

          <s-text tone="neutral">
            After changing collections, click Save so collection products are synced for the discount.
          </s-text>

          <s-divider />

          <s-text><strong>Vendors &amp; Tags</strong> (comma-separated)</s-text>

          <s-text-field
            label="Include Vendors"
            name="vendors"
            value={vendors.join(", ")}
            onChange={e => setVendors(e.currentTarget.value.split(",").map(s => s.trim()).filter(Boolean))}
          />

          <s-text-field
            label="Exclude Vendors"
            name="excludeVendors"
            value={excludeVendors.join(", ")}
            onChange={e => setExcludeVendors(e.currentTarget.value.split(",").map(s => s.trim()).filter(Boolean))}
          />

          <s-text-field
            label="Customer Tags"
            name="customerTags"
            value={customerTags.join(", ")}
            onChange={e => setCustomerTags(e.currentTarget.value.split(",").map(s => s.trim()).filter(Boolean))}
          />

          <s-divider />
          <s-text><strong>Minimum Requirements</strong></s-text>

          <s-number-field
            label="Minimum Subtotal"
            name="minimumSubtotal"
            value={String(minimumSubtotal)}
            min={0}
            onChange={event => setMinimumSubtotal(Number(event.currentTarget.value))}
          />

          <s-number-field
            label="Maximum Subtotal"
            name="maximumSubtotal"
            value={String(maximumSubtotal)}
            min={0}
            onChange={event => setMaximumSubtotal(Number(event.currentTarget.value))}
          />

          <s-number-field
            label="Minimum Quantity"
            name="minimumQuantity"
            value={String(minimumQuantity)}
            min={0}
            onChange={event => setMinimumQuantity(Number(event.currentTarget.value))}
          />

          <s-divider />
          <s-text><strong>Item Limits</strong></s-text>

          <s-number-field
            label="Maximum Quantity (reject if cart has more)"
            name="maximumQuantity"
            value={String(maximumQuantity)}
            min={0}
            onChange={event => setMaximumQuantity(Number(event.currentTarget.value))}
          />

        </s-stack>
      </s-section>
    </s-function-settings>
  );
}

function useExtensionData() {
  const { applyMetafieldChange, i18n, data, resourcePicker, picker } = shopify;

  const metafieldConfig = useMemo(
    () =>
      parseMetafield(
        data?.metafields?.find(
          metafield => metafield.key === "rules",
        )?.value,
      ),
    [data?.metafields],
  );

  const [offerType, setOfferType] = useState(metafieldConfig.offerType);
  const [buyQuantity, setBuyQuantity] = useState(metafieldConfig.buyQuantity);
  const [getQuantity, setGetQuantity] = useState(metafieldConfig.getQuantity);
  const [discountType, setDiscountType] = useState(metafieldConfig.discountType);
  const [value, setValue] = useState(metafieldConfig.value);
  const [countryEligibility, setCountryEligibility] = useState(
    metafieldConfig.conditions.countryEligibility || "all",
  );
  const [includeCountries, setIncludeCountries] = useState(
    metafieldConfig.conditions.includeCountries || [],
  );
  const [includeProducts, setIncludeProducts] = useState(metafieldConfig.conditions.includeProducts);
  const [excludeProducts, setExcludeProducts] = useState(metafieldConfig.conditions.excludeProducts);
  const [includeCollections, setIncludeCollections] = useState(metafieldConfig.conditions.includeCollections);
  const [excludeCollections, setExcludeCollections] = useState(metafieldConfig.conditions.excludeCollections);
  const [vendors, setVendors] = useState(metafieldConfig.conditions.vendors);
  const [excludeVendors, setExcludeVendors] = useState(metafieldConfig.conditions.excludeVendors);
  const [customerTags, setCustomerTags] = useState(metafieldConfig.conditions.customerTags);
  const [minimumSubtotal, setMinimumSubtotal] = useState(metafieldConfig.conditions.minimumSubtotal);
  const [maximumSubtotal, setMaximumSubtotal] = useState(metafieldConfig.conditions.maximumSubtotal);
  const [minimumQuantity, setMinimumQuantity] = useState(metafieldConfig.conditions.minimumQuantity);
  const [maximumQuantity, setMaximumQuantity] = useState(metafieldConfig.conditions.maximumQuantity);
  const [usageLimitPerCoupon, setUsageLimitPerCoupon] = useState(metafieldConfig.conditions.usageLimitPerCoupon);
  const [usageLimitPerUser, setUsageLimitPerUser] = useState(metafieldConfig.conditions.usageLimitPerUser);
  const [startDate, setStartDate] = useState(metafieldConfig.conditions.startDate);
  const [endDate, setEndDate] = useState(metafieldConfig.conditions.endDate);

  const [loading, setLoading] = useState(false);
  const didAutoRepair = useRef(false);

  // Auto-repair: ensure top-level collection IDs + resolved product IDs exist.
  // Without top-level includeCollectionIds, inAnyCollection always returns false.
  useEffect(() => {
    if (didAutoRepair.current) return;
    const includeCols = metafieldConfig.conditions.includeCollections || [];
    const excludeCols = metafieldConfig.conditions.excludeCollections || [];
    const topInclude = metafieldConfig.includeCollectionIds || [];
    const topExclude = metafieldConfig.excludeCollectionIds || [];
    const missingTopLevel =
      JSON.stringify(topInclude) !== JSON.stringify(includeCols) ||
      JSON.stringify(topExclude) !== JSON.stringify(excludeCols);
    const missingProductIds =
      (includeCols.length > 0 &&
        !(metafieldConfig.conditions.includeCollectionProductIds || []).length) ||
      (excludeCols.length > 0 &&
        !(metafieldConfig.conditions.excludeCollectionProductIds || []).length);

    if (missingTopLevel || missingProductIds) {
      didAutoRepair.current = true;
      applyExtensionMetafieldChange().catch(() => {});
    }
  }, []);

  const resetForm = () => {
    setOfferType(metafieldConfig.offerType);
    setBuyQuantity(metafieldConfig.buyQuantity);
    setGetQuantity(metafieldConfig.getQuantity);
    setDiscountType(metafieldConfig.discountType);
    setValue(metafieldConfig.value);
    setCountryEligibility(metafieldConfig.conditions.countryEligibility || "all");
    setIncludeCountries(metafieldConfig.conditions.includeCountries || []);
    setIncludeProducts(metafieldConfig.conditions.includeProducts);
    setExcludeProducts(metafieldConfig.conditions.excludeProducts);
    setIncludeCollections(metafieldConfig.conditions.includeCollections);
    setExcludeCollections(metafieldConfig.conditions.excludeCollections);
    setVendors(metafieldConfig.conditions.vendors);
    setExcludeVendors(metafieldConfig.conditions.excludeVendors);
    setCustomerTags(metafieldConfig.conditions.customerTags);
    setMinimumSubtotal(metafieldConfig.conditions.minimumSubtotal);
    setMaximumSubtotal(metafieldConfig.conditions.maximumSubtotal);
    setMinimumQuantity(metafieldConfig.conditions.minimumQuantity);
    setMaximumQuantity(metafieldConfig.conditions.maximumQuantity);
    setUsageLimitPerCoupon(metafieldConfig.conditions.usageLimitPerCoupon);
    setUsageLimitPerUser(metafieldConfig.conditions.usageLimitPerUser);
    setStartDate(metafieldConfig.conditions.startDate);
    setEndDate(metafieldConfig.conditions.endDate);
  };

  const onSelectResources = async (type, currentSelection, setSelection) => {
    const selection = await resourcePicker({
      type, // 'product' or 'collection'
      selectionIds: currentSelection.map(id => ({ id })),
      action: "select",
      multiple: true,
    });
    if (selection) {
      // Simply update state — the hidden s-text-field whose value is bound to
      // selectionsSerialized will automatically re-render with the new value,
      // triggering s-function-settings dirty detection and showing the Save bar.
      setSelection(selection.map(s => s.id));
    }
  };

  const onBrowseCountries = async () => {
    const selectedSet = new Set(includeCountries);
    const pickerInstance = await picker({
      heading: "Add countries",
      multiple: true,
      headers: [{ content: "Code", type: "string" }],
      items: SHIPPING_COUNTRIES.map((country) => ({
        id: country.code,
        heading: country.name,
        data: [country.code],
        selected: selectedSet.has(country.code),
      })),
    });
    const selected = await pickerInstance.selected;
    if (selected) {
      setIncludeCountries(selected);
    }
  };

  async function applyExtensionMetafieldChange() {
    const includeCollectionProductIds =
      await fetchProductIdsFromCollections(includeCollections);
    const excludeCollectionProductIds =
      await fetchProductIdsFromCollections(excludeCollections);

    await applyMetafieldChange({
      type: "updateMetafield",
      namespace: "migration",
      key: "rules",
      value: JSON.stringify({
        offerType,
        buyQuantity,
        getQuantity,
        discountType,
        value,
        // Top-level keys required for Function input query variables (inAnyCollection)
        includeCollectionIds: includeCollections || [],
        excludeCollectionIds: excludeCollections || [],
        conditions: {
          includeProducts,
          excludeProducts,
          includeCollections,
          excludeCollections,
          // Resolved product IDs so Function can match collection products reliably
          includeCollectionProductIds,
          excludeCollectionProductIds,
          vendors,
          excludeVendors,
          customerTags,
          countryEligibility,
          includeCountries,
          minimumSubtotal,
          maximumSubtotal,
          minimumQuantity,
          maximumQuantity,
          usageLimitPerCoupon,
          usageLimitPerUser,
          startDate,
          endDate
        }
      }),
      valueType: "json",
    });
  }

  return {
    applyExtensionMetafieldChange,
    i18n,
    metafieldConfig,
    resetForm,
    loading,

    offerType, setOfferType,
    buyQuantity, setBuyQuantity,
    getQuantity, setGetQuantity,
    discountType, setDiscountType,
    value, setValue,
    countryEligibility, setCountryEligibility,
    includeCountries, setIncludeCountries,
    includeProducts, setIncludeProducts,
    excludeProducts, setExcludeProducts,
    includeCollections, setIncludeCollections,
    excludeCollections, setExcludeCollections,
    vendors, setVendors,
    excludeVendors, setExcludeVendors,
    customerTags, setCustomerTags,
    minimumSubtotal, setMinimumSubtotal,
    maximumSubtotal, setMaximumSubtotal,
    minimumQuantity, setMinimumQuantity,
    maximumQuantity, setMaximumQuantity,
    usageLimitPerCoupon, setUsageLimitPerCoupon,
    usageLimitPerUser, setUsageLimitPerUser,
    startDate, setStartDate,
    endDate, setEndDate,

    onSelectResources,
    onBrowseCountries,
  };
}

function parseMetafield(value) {
  try {
    const parsed = JSON.parse(value || "{}");
    return {
      isParent: Boolean(parsed.isParent),
      children: Array.isArray(parsed.children) ? parsed.children : undefined,
      offerType: parsed.offerType ?? "product",
      buyQuantity: Number(parsed.buyQuantity ?? 1),
      getQuantity: Number(parsed.getQuantity ?? 1),
      discountType: parsed.discountType ?? "percentage",
      value: Number(parsed.value ?? 0),
      includeCollectionIds: parsed.includeCollectionIds ?? [],
      excludeCollectionIds: parsed.excludeCollectionIds ?? [],
      conditions: {
        includeProducts: parsed.conditions?.includeProducts ?? [],
        excludeProducts: parsed.conditions?.excludeProducts ?? [],
        includeCollections: parsed.conditions?.includeCollections ?? [],
        excludeCollections: parsed.conditions?.excludeCollections ?? [],
        includeCollectionProductIds:
          parsed.conditions?.includeCollectionProductIds ?? [],
        excludeCollectionProductIds:
          parsed.conditions?.excludeCollectionProductIds ?? [],
        vendors: parsed.conditions?.vendors ?? [],
        excludeVendors: parsed.conditions?.excludeVendors ?? [],
        customerTags: parsed.conditions?.customerTags ?? [],
        customerSegments: parsed.conditions?.customerSegments ?? [],
        countryEligibility: parsed.conditions?.countryEligibility ?? "all",
        includeCountries: parsed.conditions?.includeCountries ?? [],
        minimumSubtotal: Number(parsed.conditions?.minimumSubtotal ?? 0),
        maximumSubtotal: Number(parsed.conditions?.maximumSubtotal ?? 0),
        minimumQuantity: Number(parsed.conditions?.minimumQuantity ?? 0),
        maximumQuantity: Number(parsed.conditions?.maximumQuantity ?? 0),
        usageLimitPerCoupon: Number(parsed.conditions?.usageLimitPerCoupon ?? 0),
        usageLimitPerUser: Number(parsed.conditions?.usageLimitPerUser ?? 0),
        startDate: parsed.conditions?.startDate ?? "",
        endDate: parsed.conditions?.endDate ?? ""
      }
    };
  } catch {
    return {
      isParent: false,
      children: undefined,
      offerType: "product",
      buyQuantity: 1,
      getQuantity: 1,
      discountType: "percentage",
      value: 0,
      includeCollectionIds: [],
      excludeCollectionIds: [],
      conditions: {
        includeProducts: [],
        excludeProducts: [],
        includeCollections: [],
        excludeCollections: [],
        includeCollectionProductIds: [],
        excludeCollectionProductIds: [],
        vendors: [],
        excludeVendors: [],
        customerTags: [],
        customerSegments: [],
        countryEligibility: "all",
        includeCountries: [],
        minimumSubtotal: 0,
        maximumSubtotal: 0,
        minimumQuantity: 0,
        maximumQuantity: 0,
        usageLimitPerCoupon: 0,
        usageLimitPerUser: 0,
        startDate: "",
        endDate: ""
      }
    };
  }
}

/**
 * Resolve collection → product IDs via Admin GraphQL so the Function
 * can match collection products even if inAnyCollection variables fail.
 */
async function fetchProductIdsFromCollections(collectionIds) {
  if (!collectionIds || collectionIds.length === 0) {
    return [];
  }

  const productIds = [];

  for (const collectionId of collectionIds) {
    let cursor = null;
    let hasNextPage = true;
    let pages = 0;

    while (hasNextPage && pages < 10) {
      pages += 1;
      try {
        const response = await fetch("shopify:admin/api/graphql.json", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            query: `#graphql
              query CollectionProducts($id: ID!, $cursor: String) {
                collection(id: $id) {
                  products(first: 100, after: $cursor) {
                    nodes { id }
                    pageInfo { hasNextPage endCursor }
                  }
                }
              }
            `,
            variables: { id: collectionId, cursor },
          }),
        });
        const json = await response.json();
        const products = json?.data?.collection?.products;
        if (!products) {
          break;
        }
        for (const node of products.nodes || []) {
          if (node?.id) {
            productIds.push(node.id);
          }
        }
        hasNextPage = Boolean(products.pageInfo?.hasNextPage);
        cursor = products.pageInfo?.endCursor || null;
      } catch {
        break;
      }
    }
  }

  return [...new Set(productIds)];
}
