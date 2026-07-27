import { useEffect, useState } from "react";
import {
  useFetcher,
  useLoaderData,
  useNavigation,
  useRouteError,
} from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";

/** Common ISO country codes for free-shipping destination selection */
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

/**
 * Fetch all product IDs belonging to the given collections.
 */
async function fetchProductIdsFromCollections(admin, collectionIds) {
  if (!collectionIds?.length) return [];
  const productIds = [];

  for (const collectionId of collectionIds) {
    let cursor = null;
    let hasNextPage = true;
    let pages = 0;

    while (hasNextPage && pages < 10) {
      pages += 1;
      const response = await admin.graphql(
        `#graphql
        query CollectionProducts($id: ID!, $cursor: String) {
          collection(id: $id) {
            products(first: 100, after: $cursor) {
              nodes { id }
              pageInfo { hasNextPage endCursor }
            }
          }
        }
        `,
        { variables: { id: collectionId, cursor } },
      );
      const json = await response.json();
      const products = json?.data?.collection?.products;
      if (!products) break;
      for (const node of products.nodes || []) {
        if (node?.id) productIds.push(node.id);
      }
      hasNextPage = Boolean(products.pageInfo?.hasNextPage);
      cursor = products.pageInfo?.endCursor || null;
    }
  }

  return [...new Set(productIds)];
}

/**
 * Ensure each discount metafield has top-level includeCollectionIds /
 * excludeCollectionIds (required by Function input query variables) and
 * resolved collection product IDs for reliable matching.
 * @returns {Promise<number>} number of discounts updated
 */
async function repairDiscountCollectionMetafields(admin, discountIds, { force = false } = {}) {
  let repaired = 0;

  for (const ownerId of discountIds) {
    try {
      const response = await admin.graphql(
        `#graphql
        query DiscountRules($id: ID!) {
          discountNode(id: $id) {
            id
            metafield(namespace: "migration", key: "rules") {
              id
              value
            }
          }
        }
        `,
        { variables: { id: ownerId } },
      );
      const json = await response.json();
      if (json.errors?.length) {
        console.error("Repair query errors:", ownerId, json.errors);
        continue;
      }

      const raw = json?.data?.discountNode?.metafield?.value;
      if (!raw) continue;

      let rules;
      try {
        rules = JSON.parse(raw);
      } catch {
        continue;
      }

      const includeCollections = rules?.conditions?.includeCollections || [];
      const excludeCollections = rules?.conditions?.excludeCollections || [];

      if (includeCollections.length === 0 && excludeCollections.length === 0) {
        continue;
      }

      const existingIncludeIds = rules?.includeCollectionIds || [];
      const existingExcludeIds = rules?.excludeCollectionIds || [];
      const existingIncludeProducts =
        rules?.conditions?.includeCollectionProductIds || [];
      const existingExcludeProducts =
        rules?.conditions?.excludeCollectionProductIds || [];

      const needsTopLevel =
        JSON.stringify(existingIncludeIds) !==
          JSON.stringify(includeCollections) ||
        JSON.stringify(existingExcludeIds) !==
          JSON.stringify(excludeCollections);

      const needsProductIds =
        (includeCollections.length > 0 &&
          existingIncludeProducts.length === 0) ||
        (excludeCollections.length > 0 &&
          existingExcludeProducts.length === 0);

      if (!force && !needsTopLevel && !needsProductIds) continue;

      const includeCollectionProductIds =
        await fetchProductIdsFromCollections(admin, includeCollections);
      const excludeCollectionProductIds =
        await fetchProductIdsFromCollections(admin, excludeCollections);

      const repairedRules = {
        ...rules,
        includeCollectionIds: includeCollections,
        excludeCollectionIds: excludeCollections,
        conditions: {
          ...(rules.conditions || {}),
          includeCollections,
          excludeCollections,
          includeCollectionProductIds,
          excludeCollectionProductIds,
        },
      };

      const saveResponse = await admin.graphql(
        `#graphql
        mutation RepairRules($metafields: [MetafieldsSetInput!]!) {
          metafieldsSet(metafields: $metafields) {
            metafields { id }
            userErrors { field message }
          }
        }
        `,
        {
          variables: {
            metafields: [
              {
                ownerId,
                namespace: "migration",
                key: "rules",
                type: "json",
                value: JSON.stringify(repairedRules),
              },
            ],
          },
        },
      );
      const saveJson = await saveResponse.json();
      const userErrors = saveJson?.data?.metafieldsSet?.userErrors || [];
      if (userErrors.length) {
        console.error("Repair save errors:", ownerId, userErrors);
        continue;
      }

      repaired += 1;
      console.log(
        "Repaired discount collections:",
        ownerId,
        "includeProductsFromCollections=",
        includeCollectionProductIds.length,
      );
    } catch (error) {
      console.error("Failed to repair discount metafield:", ownerId, error);
    }
  }

  return repaired;
}

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);

  let shopifyFunctions = [];
  let appDiscounts = [];
  let graphqlError = null;

  try {
    // Keep this loader lean so the app shell renders quickly.
    // Customers are loaded on demand via /app/customers.
    const response = await admin.graphql(
      `#graphql
      query GetDiscountData {
        shopifyFunctions(first: 25) {
          nodes {
            id
            title
            apiType
          }
        }
        discountNodes(first: 25, reverse: true, query: "type:app") {
          nodes {
            id
            discount {
              __typename
              ... on DiscountCodeApp {
                title
                status
                codes(first: 1) {
                  nodes {
                    code
                  }
                }
                appDiscountType {
                  functionId
                }
              }
              ... on DiscountAutomaticApp {
                title
                status
                appDiscountType {
                  functionId
                }
              }
            }
          }
        }
      }
      `,
    );

    const responseJson = await response.json();

    if (responseJson.errors?.length) {
      console.error("GraphQL errors:", JSON.stringify(responseJson.errors, null, 2));
      graphqlError = responseJson.errors.map((e) => e.message).join("; ");
    }

    shopifyFunctions = responseJson.data?.shopifyFunctions?.nodes || [];
    const discountNodes = responseJson.data?.discountNodes?.nodes || [];

    const functionIds = shopifyFunctions.map((f) => f.id);
    appDiscounts = discountNodes
      .filter(
        (node) =>
          node.discount &&
          node.discount.appDiscountType &&
          functionIds.includes(node.discount.appDiscountType.functionId),
      )
      .map((node) => ({
        id: node.id,
        ...node.discount,
      }));
  } catch (error) {
    const graphQLErrors =
      error?.body?.errors?.graphQLErrors ||
      error?.body?.errors ||
      error?.response?.body?.errors;
    console.error("Discount loader failed:", error?.message || error);
    if (graphQLErrors) {
      console.error("GraphQL error details:", JSON.stringify(graphQLErrors, null, 2));
    }
    graphqlError =
      error?.message ||
      "Failed to load discount data from Shopify. Check app scopes and try reinstalling the app.";
  }

  return {
    shopifyFunctions,
    appDiscounts,
    customers: [],
    shop: session.shop,
    graphqlError,
  };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const formData = await request.formData();

  // Force-sync collection IDs + product membership for all app discounts
  if (formData.get("intent") === "syncCollections") {
    const listResponse = await admin.graphql(
      `#graphql
      query AppDiscountIds {
        shopifyFunctions(first: 25) { nodes { id } }
        discountNodes(first: 50, reverse: true, query: "type:app") {
          nodes {
            id
            discount {
              ... on DiscountCodeApp { appDiscountType { functionId } }
              ... on DiscountAutomaticApp { appDiscountType { functionId } }
            }
          }
        }
      }
      `,
    );
    const listJson = await listResponse.json();
    const functionIds = (listJson.data?.shopifyFunctions?.nodes || []).map(
      (f) => f.id,
    );
    const discountIds = (listJson.data?.discountNodes?.nodes || [])
      .filter((node) =>
        functionIds.includes(node.discount?.appDiscountType?.functionId),
      )
      .map((node) => node.id);

    const synced = await repairDiscountCollectionMetafields(admin, discountIds, {
      force: true,
    });
    return {
      synced: true,
      syncedCount: synced,
      message: `Synced collections on ${synced} discount(s). Refresh your cart.`,
    };
  }

  const title = formData.get("title");
  const classType = formData.get("classType"); // "code" or "automatic"
  const code = formData.get("code");
  const functionId = formData.get("functionId");
  const offerType = String(formData.get("offerType") || "product"); // product | order | shipping | bxgy
  const discountType = formData.get("discountType"); // "percentage" or "fixed_amount"
  const value = formData.get("value");

  if (!title || !functionId || !discountType || !value) {
    return { error: "Please fill in all required fields." };
  }

  if (!["product", "order", "shipping", "bxgy"].includes(offerType)) {
    return { error: "Please select a valid discount offer type." };
  }

  const parseCsv = (raw) =>
    String(raw || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

  const parseJsonArray = (raw) => {
    try {
      const parsed = JSON.parse(String(raw || "[]"));
      return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
    } catch {
      return [];
    }
  };

  const parseNumber = (raw) => {
    const n = Number(raw);
    return Number.isFinite(n) ? n : 0;
  };

  const includeCollections = parseJsonArray(formData.get("includeCollections"));
  const excludeCollections = parseJsonArray(formData.get("excludeCollections"));

  const includeCollectionProductIds =
    await fetchProductIdsFromCollections(admin, includeCollections);
  const excludeCollectionProductIds =
    await fetchProductIdsFromCollections(admin, excludeCollections);

  const rules = {
    offerType,
    discountType,
    value: parseFloat(value),
    // Buy X Get Y defaults (Buy 1 Get 1 free) — used when offerType === "bxgy"
    buyQuantity: Math.max(1, parseNumber(formData.get("buyQuantity")) || 1),
    getQuantity: Math.max(1, parseNumber(formData.get("getQuantity")) || 1),
    // Top-level keys required for Function input query variables (inAnyCollection)
    includeCollectionIds: includeCollections,
    excludeCollectionIds: excludeCollections,
    conditions: {
      includeProducts: parseJsonArray(formData.get("includeProducts")),
      excludeProducts: parseJsonArray(formData.get("excludeProducts")),
      includeCollections,
      excludeCollections,
      includeCollectionProductIds,
      excludeCollectionProductIds,
      vendors: parseCsv(formData.get("vendors")),
      excludeVendors: parseCsv(formData.get("excludeVendors")),
      customerTags: parseCsv(formData.get("customerTags")),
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

  const includeCustomers = rules.conditions.includeCustomers;
  const customerEligibility = String(formData.get("customerEligibility") || "all");
  const countryEligibility = rules.conditions.countryEligibility;
  const includeCountries = rules.conditions.includeCountries;

  if (customerEligibility === "specific" && includeCustomers.length === 0) {
    return {
      error: "Select at least one customer, or choose All customers.",
    };
  }

  if (
    offerType === "shipping" &&
    countryEligibility === "selected" &&
    includeCountries.length === 0
  ) {
    return {
      error: "Select at least one country, or choose All countries.",
    };
  }

  const context =
    customerEligibility === "specific" && includeCustomers.length > 0
      ? { customers: { add: includeCustomers } }
      : { all: "ALL" };

  // Map offer type → Shopify discount classes (unified discounts API)
  const discountClassesByOffer = {
    product: ["PRODUCT"],
    order: ["ORDER"],
    shipping: ["SHIPPING"],
    bxgy: ["PRODUCT"],
  };
  const discountClasses = discountClassesByOffer[offerType] || ["PRODUCT"];

  const usageLimitPerCoupon = rules.conditions.usageLimitPerCoupon;
  const usageLimitPerUser = rules.conditions.usageLimitPerUser;

  const startsAt = rules.conditions.startDate
    ? new Date(`${rules.conditions.startDate}T00:00:00`).toISOString()
    : new Date().toISOString();

  const endsAt = rules.conditions.endDate
    ? new Date(`${rules.conditions.endDate}T23:59:59`).toISOString()
    : undefined;

  const nativeUsageLimits = {};
  if (classType === "code") {
    if (usageLimitPerCoupon > 0) {
      nativeUsageLimits.usageLimit = usageLimitPerCoupon;
    }
    if (usageLimitPerUser > 0) {
      nativeUsageLimits.appliesOncePerCustomer = true;
    }
  }

  let response;
  if (classType === "code") {
    if (!code) {
      return { error: "Discount code is required for code discounts." };
    }
    response = await admin.graphql(
      `#graphql
      mutation discountCodeAppCreate($codeAppDiscount: DiscountCodeAppInput!) {
        discountCodeAppCreate(codeAppDiscount: $codeAppDiscount) {
          codeAppDiscount {
            discountId
          }
          userErrors {
            field
            message
          }
        }
      }
      `,
      {
        variables: {
          codeAppDiscount: {
            title,
            code,
            functionId,
            startsAt,
            ...(endsAt ? { endsAt } : {}),
            discountClasses,
            context,
            ...nativeUsageLimits,
            metafields: [
              {
                namespace: "migration",
                key: "rules",
                type: "json",
                value: JSON.stringify(rules),
              },
            ],
          },
        },
      },
    );
  } else {
    response = await admin.graphql(
      `#graphql
      mutation discountAutomaticAppCreate($automaticAppDiscount: DiscountAutomaticAppInput!) {
        discountAutomaticAppCreate(automaticAppDiscount: $automaticAppDiscount) {
          automaticAppDiscount {
            discountId
          }
          userErrors {
            field
            message
          }
        }
      }
      `,
      {
        variables: {
          automaticAppDiscount: {
            title,
            functionId,
            startsAt,
            ...(endsAt ? { endsAt } : {}),
            discountClasses,
            context,
            metafields: [
              {
                namespace: "migration",
                key: "rules",
                type: "json",
                value: JSON.stringify(rules),
              },
            ],
          },
        },
      },
    );
  }

  const responseJson = await response.json();
  const data = responseJson.data;

  if (classType === "code") {
    const result = data?.discountCodeAppCreate;
    if (result?.userErrors?.length > 0) {
      return { errors: result.userErrors };
    }
    const discountId = result?.codeAppDiscount?.discountId;
    if (discountId) {
      const numericId = discountId.split("/").pop();
      const shopDomainWithoutHost = session.shop.replace(".myshopify.com", "");
      const redirectUrl = `https://admin.shopify.com/store/${shopDomainWithoutHost}/discounts/${numericId}`;
      return { success: true, redirectUrl };
    }
  } else {
    const result = data?.discountAutomaticAppCreate;
    if (result?.userErrors?.length > 0) {
      return { errors: result.userErrors };
    }
    const discountId = result?.automaticAppDiscount?.discountId;
    if (discountId) {
      const numericId = discountId.split("/").pop();
      const shopDomainWithoutHost = session.shop.replace(".myshopify.com", "");
      const redirectUrl = `https://admin.shopify.com/store/${shopDomainWithoutHost}/discounts/${numericId}`;
      return { success: true, redirectUrl };
    }
  }

  return { error: "An unexpected error occurred during discount creation." };
};

function AppLoader({ message = "Loading Condition Discount…" }) {
  return (
    <div
      style={{
        minHeight: "70vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
        fontFamily:
          "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
        background: "linear-gradient(180deg, #f6fbfa 0%, #ffffff 100%)",
      }}
    >
      <div style={{ textAlign: "center", maxWidth: 360 }}>
        <div
          style={{
            width: 44,
            height: 44,
            margin: "0 auto 16px",
            borderRadius: "50%",
            border: "3px solid #d7ebe7",
            borderTopColor: "#0f766e",
            animation: "dd-spin 0.8s linear infinite",
          }}
        />
        <div
          style={{
            fontSize: "1.05rem",
            fontWeight: 700,
            color: "#0f172a",
            marginBottom: 6,
          }}
        >
          {message}
        </div>
        <div style={{ fontSize: "0.9rem", color: "#64748b", lineHeight: 1.45 }}>
          Preparing your discounts and settings…
        </div>
        <style>{`
          @keyframes dd-spin {
            to { transform: rotate(360deg); }
          }
        `}</style>
      </div>
    </div>
  );
}

export function HydrateFallback() {
  return <AppLoader />;
}

export default function Index() {
  const { shopifyFunctions, appDiscounts, shop, graphqlError } =
    useLoaderData();
  const navigation = useNavigation();
  const isPageLoading = navigation.state === "loading";
  const fetcher = useFetcher();
  const syncFetcher = useFetcher();
  const customersFetcher = useFetcher();
  const shopify = useAppBridge();

  const [classType, setClassType] = useState("code");
  const [title, setTitle] = useState("");
  const [code, setCode] = useState("");
  const [functionId, setFunctionId] = useState(shopifyFunctions[0]?.id || "");
  const [offerType, setOfferType] = useState("product");
  const [discountType, setDiscountType] = useState("percentage");
  const [value, setValue] = useState("10");
  const [buyQuantity, setBuyQuantity] = useState("1");
  const [getQuantity, setGetQuantity] = useState("1");

  const [includeProducts, setIncludeProducts] = useState([]);
  const [excludeProducts, setExcludeProducts] = useState([]);
  const [includeCollections, setIncludeCollections] = useState([]);
  const [excludeCollections, setExcludeCollections] = useState([]);
  const [vendors, setVendors] = useState("");
  const [excludeVendors, setExcludeVendors] = useState("");
  const [customerTags, setCustomerTags] = useState("");
  const [customerEligibility, setCustomerEligibility] = useState("all");
  const [includeCustomers, setIncludeCustomers] = useState([]);
  const [customerSearch, setCustomerSearch] = useState("");
  const [customerBrowseOpen, setCustomerBrowseOpen] = useState(false);
  const [customerDraft, setCustomerDraft] = useState([]);
  const [customerModalSearch, setCustomerModalSearch] = useState("");
  const [countryEligibility, setCountryEligibility] = useState("all");
  const [includeCountries, setIncludeCountries] = useState([]);
  const [countrySearch, setCountrySearch] = useState("");
  const [countryBrowseOpen, setCountryBrowseOpen] = useState(false);
  const [countryDraft, setCountryDraft] = useState([]);
  const [countryModalSearch, setCountryModalSearch] = useState("");
  const [minimumSubtotal, setMinimumSubtotal] = useState("0");
  const [maximumSubtotal, setMaximumSubtotal] = useState("0");
  const [minimumQuantity, setMinimumQuantity] = useState("0");
  const [maximumQuantity, setMaximumQuantity] = useState("0");
  const [usageLimitPerCoupon, setUsageLimitPerCoupon] = useState("0");
  const [usageLimitPerUser, setUsageLimitPerUser] = useState("0");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [discountPage, setDiscountPage] = useState(1);

  const DISCOUNTS_PER_PAGE = 6;
  const isLoading = ["loading", "submitting"].includes(fetcher.state);
  const activeCount = appDiscounts.filter(
    (d) => (d.status || "").toLowerCase() === "active",
  ).length;
  const discountTotalPages = Math.max(
    1,
    Math.ceil(appDiscounts.length / DISCOUNTS_PER_PAGE),
  );
  const paginatedDiscounts = appDiscounts.slice(
    (discountPage - 1) * DISCOUNTS_PER_PAGE,
    discountPage * DISCOUNTS_PER_PAGE,
  );

  useEffect(() => {
    if (discountPage > discountTotalPages) {
      setDiscountPage(discountTotalPages);
    }
  }, [discountPage, discountTotalPages]);

  const allCustomers = customersFetcher.data?.customers || [];

  const filterCustomerList = (list, query) => {
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (customer) =>
        (customer.displayName || "").toLowerCase().includes(q) ||
        (customer.email || "").toLowerCase().includes(q),
    );
  };

  const filteredModalCustomers = filterCustomerList(
    allCustomers,
    customerModalSearch,
  );

  const selectedCustomerMeta = includeCustomers
    .map((id) => {
      const found = allCustomers.find((c) => c.id === id);
      return (
        found || {
          id,
          displayName: id.split("/").pop() || "Customer",
          email: "",
        }
      );
    })
    .filter((customer) => {
      const q = customerSearch.trim().toLowerCase();
      if (!q) return true;
      return (
        (customer.displayName || "").toLowerCase().includes(q) ||
        (customer.email || "").toLowerCase().includes(q)
      );
    });

  useEffect(() => {
    if (
      (customerEligibility === "specific" || customerBrowseOpen) &&
      customersFetcher.state === "idle" &&
      !customersFetcher.data
    ) {
      customersFetcher.load("/app/customers");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once when needed
  }, [
    customerEligibility,
    customerBrowseOpen,
    customersFetcher.state,
    customersFetcher.data,
  ]);

  const filterCountryList = (list, query) => {
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (country) =>
        country.name.toLowerCase().includes(q) ||
        country.code.toLowerCase().includes(q),
    );
  };

  const filteredModalCountries = filterCountryList(
    SHIPPING_COUNTRIES,
    countryModalSearch,
  );

  const openCustomerBrowse = (initialSearch = "") => {
    setCustomerDraft([...includeCustomers]);
    setCustomerModalSearch(initialSearch);
    setCustomerBrowseOpen(true);
    if (customersFetcher.state === "idle" && !customersFetcher.data) {
      customersFetcher.load("/app/customers");
    }
  };

  const toggleCustomerDraft = (customerId) => {
    setCustomerDraft((prev) =>
      prev.includes(customerId)
        ? prev.filter((id) => id !== customerId)
        : [...prev, customerId],
    );
  };

  const addDraftCustomers = () => {
    setIncludeCustomers(customerDraft);
    setCustomerBrowseOpen(false);
    setCustomerSearch("");
  };

  const removeCustomer = (customerId) => {
    setIncludeCustomers((prev) => prev.filter((id) => id !== customerId));
  };

  const openCountryBrowse = (initialSearch = "") => {
    setCountryDraft([...includeCountries]);
    setCountryModalSearch(initialSearch);
    setCountryBrowseOpen(true);
  };

  const toggleCountryDraft = (countryCode) => {
    setCountryDraft((prev) =>
      prev.includes(countryCode)
        ? prev.filter((code) => code !== countryCode)
        : [...prev, countryCode],
    );
  };

  const addDraftCountries = () => {
    setIncludeCountries(countryDraft);
    setCountryBrowseOpen(false);
    setCountrySearch("");
  };

  const removeCountry = (countryCode) => {
    setIncludeCountries((prev) => prev.filter((code) => code !== countryCode));
  };

  const selectedCountryMeta = includeCountries
    .map((code) => SHIPPING_COUNTRIES.find((c) => c.code === code) || { code, name: code })
    .filter((country) => {
      const q = countrySearch.trim().toLowerCase();
      if (!q) return true;
      return (
        country.name.toLowerCase().includes(q) ||
        country.code.toLowerCase().includes(q)
      );
    });

  useEffect(() => {
    if (shopifyFunctions.length > 0 && !functionId) {
      setFunctionId(shopifyFunctions[0].id);
    }
  }, [shopifyFunctions, functionId]);

  useEffect(() => {
    if (fetcher.data?.success && fetcher.data?.redirectUrl) {
      shopify.toast.show("Discount created successfully!");
      window.open(fetcher.data.redirectUrl, "_top");
    }
  }, [fetcher.data, shopify]);

  useEffect(() => {
    if (syncFetcher.data?.synced) {
      shopify.toast.show(
        syncFetcher.data.message ||
          `Synced ${syncFetcher.data.syncedCount} discount(s)`,
      );
    }
  }, [syncFetcher.data, shopify]);

  const onSelectResources = async (type, currentSelection, setSelection) => {
    try {
      const selection = await shopify.resourcePicker({
        type,
        multiple: true,
        selectionIds: currentSelection.map((id) => ({ id })),
        action: "select",
      });
      if (selection) {
        setSelection(selection.map((item) => item.id));
      }
    } catch (error) {
      console.error("Resource picker failed:", error);
      shopify.toast.show("Could not open resource picker");
    }
  };

  const hasErrors = fetcher.data?.errors || fetcher.data?.error;
  const shopDomainWithoutHost = shop.replace(".myshopify.com", "");
  const isSyncing = syncFetcher.state !== "idle";

  if (isPageLoading) {
    return <AppLoader message="Loading Condition Discount…" />;
  }

  return (
    <div className="dd">
      {isSyncing ? (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 2000,
            background: "rgba(255,255,255,0.72)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <AppLoader message="Syncing collection rules…" />
        </div>
      ) : null}
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Fraunces:opsz,wght@9..144,600;9..144,700&display=swap');

        .dd {
          --ink: #1a2332;
          --ink-soft: #4a5568;
          --muted: #6b7a90;
          --line: #e4e9f0;
          --surface: #ffffff;
          --canvas: #f3f6f9;
          --accent: #0f766e;
          --accent-hover: #0d9488;
          --accent-soft: #e6f5f3;
          --warn-bg: #fff7ed;
          --warn-ink: #9a3412;
          --danger-bg: #fef2f2;
          --danger-ink: #b91c1c;
          --ok-bg: #ecfdf5;
          --ok-ink: #047857;
          --radius: 14px;
          --shadow: 0 1px 2px rgba(26, 35, 50, 0.04), 0 8px 24px rgba(26, 35, 50, 0.06);

          font-family: "Plus Jakarta Sans", system-ui, sans-serif;
          color: var(--ink);
          background:
            radial-gradient(1200px 500px at 0% -10%, #d8efe9 0%, transparent 55%),
            radial-gradient(900px 420px at 100% 0%, #dde7f5 0%, transparent 50%),
            var(--canvas);
          min-height: 100vh;
          padding: 28px 28px 48px;
          box-sizing: border-box;
        }

        .dd *, .dd *::before, .dd *::after { box-sizing: border-box; }

        .dd-hero {
          display: flex;
          align-items: flex-end;
          justify-content: space-between;
          gap: 24px;
          margin-bottom: 28px;
          animation: dd-rise 0.45s ease-out both;
        }

        .dd-kicker {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          font-size: 0.75rem;
          font-weight: 700;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: var(--accent);
          margin-bottom: 10px;
        }

        .dd-kicker span {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: var(--accent);
        }

        .dd-hero h1 {
          font-family: "Fraunces", Georgia, serif;
          font-size: clamp(1.85rem, 3vw, 2.35rem);
          font-weight: 700;
          line-height: 1.15;
          margin: 0 0 8px;
          color: var(--ink);
          letter-spacing: -0.02em;
        }

        .dd-hero p {
          margin: 0;
          max-width: 34rem;
          color: var(--ink-soft);
          font-size: 0.98rem;
          line-height: 1.55;
        }

        .dd-stats {
          display: flex;
          gap: 12px;
          flex-shrink: 0;
        }

        .dd-stat {
          background: var(--surface);
          border: 1px solid var(--line);
          border-radius: 12px;
          padding: 14px 18px;
          min-width: 108px;
          box-shadow: var(--shadow);
          animation: dd-rise 0.5s ease-out 0.08s both;
        }

        .dd-stat strong {
          display: block;
          font-size: 1.45rem;
          font-weight: 800;
          letter-spacing: -0.03em;
          color: var(--ink);
        }

        .dd-stat span {
          font-size: 0.75rem;
          font-weight: 600;
          color: var(--muted);
          text-transform: uppercase;
          letter-spacing: 0.04em;
        }

        .dd-alert {
          border-radius: 12px;
          padding: 14px 16px;
          margin-bottom: 20px;
          font-size: 0.92rem;
          line-height: 1.45;
          animation: dd-rise 0.4s ease-out both;
        }

        .dd-alert strong { display: block; margin-bottom: 4px; }
        .dd-alert ul { margin: 6px 0 0 18px; padding: 0; }
        .dd-alert--danger { background: var(--danger-bg); color: var(--danger-ink); border: 1px solid #fecaca; }
        .dd-alert--warn { background: var(--warn-bg); color: var(--warn-ink); border: 1px solid #fed7aa; }

        .dd-grid {
          display: grid;
          grid-template-columns: 0.95fr 1.15fr;
          gap: 22px;
          align-items: start;
        }

        @media (max-width: 980px) {
          .dd { padding: 20px 16px 40px; }
          .dd-hero { flex-direction: column; align-items: flex-start; }
          .dd-grid { grid-template-columns: 1fr; }
        }

        .dd-panel {
          background: var(--surface);
          border: 1px solid var(--line);
          border-radius: var(--radius);
          box-shadow: var(--shadow);
          overflow: hidden;
          animation: dd-rise 0.55s ease-out 0.12s both;
        }

        .dd-panel-head {
          padding: 20px 22px 16px;
          border-bottom: 1px solid var(--line);
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
        }

        .dd-panel-head h2 {
          margin: 0;
          font-size: 1.05rem;
          font-weight: 700;
          letter-spacing: -0.01em;
        }

        .dd-panel-head p {
          margin: 4px 0 0;
          font-size: 0.82rem;
          color: var(--muted);
        }

        .dd-panel-body { padding: 18px 22px 22px; }

        .dd-list { display: flex; flex-direction: column; gap: 10px; }

        .dd-pagination {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-top: 14px;
          padding-top: 12px;
          border-top: 1px solid var(--line);
        }

        .dd-pagination-info {
          font-size: 0.8rem;
          font-weight: 600;
          color: var(--muted);
        }

        .dd-pagination-actions {
          display: flex;
          align-items: center;
          gap: 8px;
        }

        .dd-page-btn {
          border: 1px solid #b7d4cf;
          background: #fff;
          color: var(--accent);
          font: inherit;
          font-weight: 700;
          font-size: 0.8rem;
          padding: 7px 12px;
          border-radius: 8px;
          cursor: pointer;
        }

        .dd-page-btn:hover:not(:disabled) {
          background: var(--accent);
          color: #fff;
        }

        .dd-page-btn:disabled {
          opacity: 0.4;
          cursor: not-allowed;
        }

        .dd-page-num {
          font-size: 0.8rem;
          font-weight: 700;
          color: var(--ink);
          min-width: 72px;
          text-align: center;
        }

        .dd-item {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          padding: 16px 16px;
          border: 1px solid var(--line);
          border-radius: 12px;
          background: linear-gradient(180deg, #fbfcfd 0%, #ffffff 100%);
          transition: border-color 0.2s ease, transform 0.2s ease, background 0.2s ease;
        }

        .dd-item:hover {
          border-color: #b7d4cf;
          background: var(--accent-soft);
          transform: translateY(-1px);
        }

        .dd-item-title {
          margin: 0 0 8px;
          font-size: 1rem;
          font-weight: 700;
          letter-spacing: -0.01em;
        }

        .dd-meta { display: flex; flex-wrap: wrap; gap: 6px; }

        .dd-chip {
          display: inline-flex;
          align-items: center;
          padding: 4px 9px;
          border-radius: 6px;
          font-size: 0.72rem;
          font-weight: 700;
          letter-spacing: 0.02em;
          background: #eef2f6;
          color: var(--ink-soft);
        }

        .dd-chip--code {
          background: #e8eef8;
          color: #334e78;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: 0.74rem;
        }

        .dd-chip--active { background: var(--ok-bg); color: var(--ok-ink); }
        .dd-chip--expired { background: var(--danger-bg); color: var(--danger-ink); }
        .dd-chip--scheduled { background: var(--warn-bg); color: var(--warn-ink); }

        .dd-manage {
          flex-shrink: 0;
          text-decoration: none;
          color: var(--accent);
          font-weight: 700;
          font-size: 0.86rem;
          padding: 9px 14px;
          border-radius: 8px;
          border: 1px solid #b7d4cf;
          background: #fff;
          transition: background 0.2s ease, color 0.2s ease, border-color 0.2s ease;
        }

        .dd-manage:hover {
          background: var(--accent);
          border-color: var(--accent);
          color: #fff;
        }

        .dd-empty {
          text-align: center;
          padding: 42px 20px;
          border: 1px dashed #c9d4e0;
          border-radius: 12px;
          background: #f8fafc;
        }

        .dd-empty-icon {
          width: 52px;
          height: 52px;
          margin: 0 auto 14px;
          border-radius: 14px;
          display: grid;
          place-items: center;
          background: var(--accent-soft);
          color: var(--accent);
          font-size: 1.4rem;
          font-weight: 800;
        }

        .dd-empty h3 {
          margin: 0 0 6px;
          font-size: 1.05rem;
          font-weight: 700;
        }

        .dd-empty p {
          margin: 0;
          color: var(--muted);
          font-size: 0.9rem;
          line-height: 1.5;
        }

        .dd-form { display: flex; flex-direction: column; gap: 14px; }

        .dd-field label {
          display: block;
          font-size: 0.78rem;
          font-weight: 700;
          color: var(--ink-soft);
          margin-bottom: 6px;
        }

        .dd-input, .dd-select {
          width: 100%;
          padding: 11px 12px;
          border: 1px solid var(--line);
          border-radius: 10px;
          background: #fbfcfd;
          color: var(--ink);
          font: inherit;
          font-size: 0.95rem;
          transition: border-color 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
        }

        .dd-input:focus, .dd-select:focus {
          outline: none;
          border-color: var(--accent);
          background: #fff;
          box-shadow: 0 0 0 3px rgba(15, 118, 110, 0.15);
        }

        .dd-segment {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
          padding: 4px;
          background: #eef2f6;
          border-radius: 10px;
        }

        .dd-segment label {
          margin: 0;
          cursor: pointer;
        }

        .dd-segment input { position: absolute; opacity: 0; pointer-events: none; }

        .dd-segment span {
          display: block;
          text-align: center;
          padding: 10px 8px;
          border-radius: 8px;
          font-size: 0.84rem;
          font-weight: 700;
          color: var(--muted);
          transition: background 0.2s ease, color 0.2s ease, box-shadow 0.2s ease;
        }

        .dd-segment input:checked + span {
          background: #fff;
          color: var(--ink);
          box-shadow: 0 1px 3px rgba(26, 35, 50, 0.1);
        }

        .dd-row {
          display: grid;
          grid-template-columns: 1.2fr 0.8fr;
          gap: 10px;
        }

        .dd-submit {
          margin-top: 4px;
          width: 100%;
          border: none;
          border-radius: 10px;
          padding: 13px 16px;
          background: var(--accent);
          color: #fff;
          font: inherit;
          font-weight: 700;
          font-size: 0.95rem;
          cursor: pointer;
          transition: background 0.2s ease, transform 0.15s ease;
        }

        .dd-submit:hover:not(:disabled) {
          background: var(--accent-hover);
          transform: translateY(-1px);
        }

        .dd-submit:disabled {
          opacity: 0.65;
          cursor: not-allowed;
        }

        .dd-check {
          display: flex;
          align-items: center;
          gap: 10px;
          font-size: 0.9rem;
          font-weight: 600;
          color: var(--ink-soft);
          cursor: pointer;
        }

        .dd-check input[type="checkbox"] {
          width: 16px;
          height: 16px;
          accent-color: var(--accent);
        }

        .dd-hint {
          margin: 0;
          font-size: 0.78rem;
          color: var(--muted);
          line-height: 1.45;
        }

        .dd-section-title {
          margin: 6px 0 0;
          padding-top: 8px;
          border-top: 1px solid var(--line);
          font-size: 0.8rem;
          font-weight: 800;
          letter-spacing: 0.04em;
          text-transform: uppercase;
          color: var(--accent);
        }

        .dd-picker-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
        }

        .dd-picker-btn {
          border: 1px solid #b7d4cf;
          background: #fff;
          color: var(--accent);
          font: inherit;
          font-weight: 700;
          font-size: 0.82rem;
          padding: 9px 12px;
          border-radius: 8px;
          cursor: pointer;
          transition: background 0.2s ease, color 0.2s ease;
        }

        .dd-picker-btn:hover {
          background: var(--accent);
          color: #fff;
        }

        .dd-picker-count {
          font-size: 0.8rem;
          font-weight: 600;
          color: var(--muted);
          white-space: nowrap;
        }

        .dd-create-body {
          max-height: min(78vh, 920px);
          overflow: auto;
        }

        .dd-row-3 {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 10px;
        }

        .dd-customer-box {
          border: 1px solid var(--line);
          border-radius: 10px;
          background: #fbfcfd;
          overflow: hidden;
        }

        .dd-customer-list {
          max-height: 180px;
          overflow: auto;
          padding: 6px;
          display: flex;
          flex-direction: column;
          gap: 4px;
        }

        .dd-customer-item {
          display: flex;
          align-items: flex-start;
          gap: 10px;
          padding: 8px 10px;
          border-radius: 8px;
          cursor: pointer;
          text-align: left;
        }

        .dd-customer-item:hover { background: var(--accent-soft); }

        .dd-customer-item input { margin-top: 3px; }

        .dd-customer-item strong {
          display: block;
          font-size: 0.86rem;
          font-weight: 700;
        }

        .dd-customer-item span {
          display: block;
          font-size: 0.78rem;
          color: var(--muted);
        }

        .dd-customer-empty {
          padding: 14px;
          font-size: 0.84rem;
          color: var(--muted);
          text-align: center;
        }

        .dd-search-browse {
          display: flex;
          align-items: center;
          gap: 8px;
        }

        .dd-search-browse .dd-input {
          flex: 1;
          margin: 0;
        }

        .dd-browse-btn {
          border: none;
          background: transparent;
          color: var(--accent);
          font: inherit;
          font-weight: 700;
          font-size: 0.86rem;
          padding: 8px 4px;
          cursor: pointer;
          white-space: nowrap;
        }

        .dd-browse-btn:hover { text-decoration: underline; }

        .dd-country-chips {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin-top: 10px;
        }

        .dd-country-chip {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 6px 10px;
          border-radius: 999px;
          border: 1px solid var(--line);
          background: #fff;
          font-size: 0.8rem;
          font-weight: 600;
        }

        .dd-country-chip .dd-chip-text {
          display: flex;
          flex-direction: column;
          gap: 1px;
          line-height: 1.2;
          text-align: left;
        }

        .dd-country-chip .dd-chip-text strong {
          font-size: 0.8rem;
          font-weight: 700;
        }

        .dd-country-chip .dd-chip-text small {
          font-size: 0.72rem;
          font-weight: 500;
          color: var(--muted);
        }

        .dd-country-chip button {
          border: none;
          background: transparent;
          color: var(--muted);
          cursor: pointer;
          font-size: 0.95rem;
          line-height: 1;
          padding: 0;
        }

        .dd-modal-backdrop {
          position: fixed;
          inset: 0;
          background: rgba(15, 23, 42, 0.45);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 1000;
          padding: 16px;
        }

        .dd-modal {
          width: min(480px, 100%);
          max-height: min(72vh, 640px);
          background: #fff;
          border-radius: 14px;
          box-shadow: 0 20px 50px rgba(15, 23, 42, 0.25);
          display: flex;
          flex-direction: column;
          overflow: hidden;
        }

        .dd-modal-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 16px 18px 10px;
          border-bottom: 1px solid var(--line);
        }

        .dd-modal-header h3 {
          margin: 0;
          font-size: 1.05rem;
          font-weight: 750;
        }

        .dd-modal-close {
          border: none;
          background: transparent;
          font-size: 1.25rem;
          cursor: pointer;
          color: var(--muted);
          line-height: 1;
        }

        .dd-modal-body {
          padding: 12px 18px;
          overflow: auto;
          flex: 1;
        }

        .dd-modal-footer {
          display: flex;
          justify-content: flex-end;
          gap: 8px;
          padding: 12px 18px;
          border-top: 1px solid var(--line);
        }

        .dd-modal-cancel,
        .dd-modal-add {
          font: inherit;
          font-weight: 700;
          font-size: 0.86rem;
          padding: 9px 14px;
          border-radius: 8px;
          cursor: pointer;
        }

        .dd-modal-cancel {
          border: 1px solid var(--line);
          background: #fff;
          color: var(--ink);
        }

        .dd-modal-add {
          border: none;
          background: var(--accent);
          color: #fff;
        }

        .dd-modal-add:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }

        @media (max-width: 720px) {
          .dd-row-3 { grid-template-columns: 1fr; }
        }

        @keyframes dd-rise {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}</style>

      <header className="dd-hero">
        <div>
          <div className="dd-kicker">
            <span />
            Condition Discount
          </div>
          <h1>Multi-condition discounts, one coupon</h1>
          <p>
            Set products, collections, vendors, tags, cart rules, and limits
            when you create—then manage or refine anytime from your discount list.
          </p>
          <syncFetcher.Form method="post" style={{ marginTop: 14 }}>
            <input type="hidden" name="intent" value="syncCollections" />
            <button
              type="submit"
              className="dd-picker-btn"
              disabled={syncFetcher.state !== "idle"}
            >
              {syncFetcher.state !== "idle"
                ? "Syncing…"
                : "Sync collection rules"}
            </button>
          </syncFetcher.Form>
          {syncFetcher.data?.synced ? (
            <p style={{ marginTop: 8, color: "var(--ok-ink)", fontSize: "0.85rem" }}>
              {syncFetcher.data.message}
            </p>
          ) : null}
        </div>
        <div className="dd-stats">
          <div className="dd-stat">
            <strong>{appDiscounts.length}</strong>
            <span>Total</span>
          </div>
          <div className="dd-stat">
            <strong>{activeCount}</strong>
            <span>Active</span>
          </div>
        </div>
      </header>

      {graphqlError ? (
        <div className="dd-alert dd-alert--danger">
          <strong>Could not load discount data</strong>
          {graphqlError}
        </div>
      ) : null}

      <div className="dd-grid">
        <section className="dd-panel">
          <div className="dd-panel-head">
            <div>
              <h2>Your discounts</h2>
              <p>Open Manage to review or edit conditions on an existing coupon.</p>
            </div>
          </div>
          <div className="dd-panel-body">
            {appDiscounts.length === 0 ? (
              <div className="dd-empty">
                <div className="dd-empty-icon">%</div>
                <h3>No discounts yet</h3>
                <p>
                  Use the form on the right to create a discount with all
                  conditions in one place.
                </p>
              </div>
            ) : (
              <>
                <div className="dd-list">
                  {paginatedDiscounts.map((discount) => {
                    const numericId = discount.id.split("/").pop();
                    const editUrl = `https://admin.shopify.com/store/${shopDomainWithoutHost}/discounts/${numericId}`;
                    const isCode = discount.__typename === "DiscountCodeApp";
                    const discountCode = isCode
                      ? discount.codes?.nodes?.[0]?.code
                      : null;
                    const status = (discount.status || "").toLowerCase();

                    return (
                      <article key={discount.id} className="dd-item">
                        <div>
                          <h3 className="dd-item-title">{discount.title}</h3>
                          <div className="dd-meta">
                            <span
                              className={`dd-chip ${isCode ? "dd-chip--code" : ""}`}
                            >
                              {isCode ? discountCode || "Code" : "Automatic"}
                            </span>
                            <span className={`dd-chip dd-chip--${status}`}>
                              {discount.status}
                            </span>
                          </div>
                        </div>
                        <a
                          href={editUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="dd-manage"
                        >
                          Manage
                        </a>
                      </article>
                    );
                  })}
                </div>

                {discountTotalPages > 1 ? (
                  <div className="dd-pagination">
                    <span className="dd-pagination-info">
                      Showing {(discountPage - 1) * DISCOUNTS_PER_PAGE + 1}–
                      {Math.min(
                        discountPage * DISCOUNTS_PER_PAGE,
                        appDiscounts.length,
                      )}{" "}
                      of {appDiscounts.length}
                    </span>
                    <div className="dd-pagination-actions">
                      <button
                        type="button"
                        className="dd-page-btn"
                        disabled={discountPage <= 1}
                        onClick={() =>
                          setDiscountPage((page) => Math.max(1, page - 1))
                        }
                      >
                        Previous
                      </button>
                      <span className="dd-page-num">
                        Page {discountPage} / {discountTotalPages}
                      </span>
                      <button
                        type="button"
                        className="dd-page-btn"
                        disabled={discountPage >= discountTotalPages}
                        onClick={() =>
                          setDiscountPage((page) =>
                            Math.min(discountTotalPages, page + 1),
                          )
                        }
                      >
                        Next
                      </button>
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </div>
        </section>

        <aside className="dd-panel">
          <div className="dd-panel-head">
            <div>
              <h2>Create discount</h2>
              <p>Configure every condition before you create the coupon.</p>
            </div>
          </div>
          <div className="dd-panel-body dd-create-body">
            {hasErrors ? (
              <div className="dd-alert dd-alert--danger" style={{ marginBottom: 14 }}>
                <strong>Could not create discount</strong>
                {fetcher.data?.error ? <div>{fetcher.data.error}</div> : null}
                {fetcher.data?.errors ? (
                  <ul>
                    {fetcher.data.errors.map((err, idx) => (
                      <li key={idx}>{err.message}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}

            {shopifyFunctions.length === 0 ? (
              <div className="dd-alert dd-alert--warn">
                <strong>No discount functions found</strong>
                Deploy with <strong>shopify app deploy</strong>, then refresh.
              </div>
            ) : (
              <fetcher.Form method="post" className="dd-form">
                <input
                  type="hidden"
                  name="includeProducts"
                  value={JSON.stringify(includeProducts)}
                />
                <input
                  type="hidden"
                  name="excludeProducts"
                  value={JSON.stringify(excludeProducts)}
                />
                <input
                  type="hidden"
                  name="includeCollections"
                  value={JSON.stringify(includeCollections)}
                />
                <input
                  type="hidden"
                  name="excludeCollections"
                  value={JSON.stringify(excludeCollections)}
                />
                <input
                  type="hidden"
                  name="includeCustomers"
                  value={JSON.stringify(includeCustomers)}
                />
                <input
                  type="hidden"
                  name="customerEligibility"
                  value={customerEligibility}
                />
                <input
                  type="hidden"
                  name="countryEligibility"
                  value={countryEligibility}
                />
                <input
                  type="hidden"
                  name="includeCountries"
                  value={JSON.stringify(includeCountries)}
                />

                <div className="dd-field">
                  <label>Campaign type</label>
                  <div className="dd-segment">
                    <label>
                      <input
                        type="radio"
                        name="classType"
                        value="code"
                        checked={classType === "code"}
                        onChange={() => setClassType("code")}
                      />
                      <span>Discount code</span>
                    </label>
                    <label>
                      <input
                        type="radio"
                        name="classType"
                        value="automatic"
                        checked={classType === "automatic"}
                        onChange={() => setClassType("automatic")}
                      />
                      <span>Automatic</span>
                    </label>
                  </div>
                </div>

                <div className="dd-field">
                  <label htmlFor="functionId">Discount function</label>
                  <select
                    id="functionId"
                    name="functionId"
                    className="dd-select"
                    value={functionId}
                    onChange={(e) => setFunctionId(e.target.value)}
                  >
                    {shopifyFunctions.map((fn) => (
                      <option key={fn.id} value={fn.id}>
                        {fn.title}
                      </option>
                    ))}
                  </select>
                </div>

                <p className="dd-section-title">Offer type</p>

                <div className="dd-field">
                  <label htmlFor="offerType">What kind of discount?</label>
                  <select
                    id="offerType"
                    name="offerType"
                    className="dd-select"
                    value={offerType}
                    onChange={(e) => {
                      const next = e.target.value;
                      setOfferType(next);
                      if (next === "shipping") {
                        setDiscountType("percentage");
                        setValue("100");
                      } else if (next === "bxgy") {
                        setDiscountType("percentage");
                        setValue("100");
                      } else {
                        setCountryEligibility("all");
                        setIncludeCountries([]);
                      }
                    }}
                  >
                    <option value="product">Amount off products</option>
                    <option value="order">Amount off order</option>
                    <option value="shipping">Free shipping</option>
                    <option value="bxgy">Buy X get Y</option>
                  </select>
                </div>

                {offerType === "bxgy" ? (
                  <div className="dd-row">
                    <div className="dd-field">
                      <label htmlFor="buyQuantity">Customer buys</label>
                      <input
                        id="buyQuantity"
                        name="buyQuantity"
                        type="number"
                        className="dd-input"
                        min="1"
                        value={buyQuantity}
                        onChange={(e) => setBuyQuantity(e.target.value)}
                      />
                    </div>
                    <div className="dd-field">
                      <label htmlFor="getQuantity">Customer gets</label>
                      <input
                        id="getQuantity"
                        name="getQuantity"
                        type="number"
                        className="dd-input"
                        min="1"
                        value={getQuantity}
                        onChange={(e) => setGetQuantity(e.target.value)}
                      />
                    </div>
                  </div>
                ) : null}

                {offerType === "shipping" ? (
                  <>
                    <input type="hidden" name="discountType" value="percentage" />
                    <input type="hidden" name="value" value="100" />
                  </>
                ) : null}

                <div className="dd-row">
                  <div className="dd-field">
                    <label htmlFor="discountType">
                      {offerType === "shipping"
                        ? "Shipping discount method"
                        : offerType === "bxgy"
                          ? "Get Y discount method"
                          : "Method"}
                    </label>
                    <select
                      id="discountType"
                      name={offerType === "shipping" ? undefined : "discountType"}
                      className="dd-select"
                      value={discountType}
                      onChange={(e) => setDiscountType(e.target.value)}
                      disabled={offerType === "shipping"}
                    >
                      <option value="percentage">Percentage (%)</option>
                      <option value="fixed_amount">Fixed amount</option>
                    </select>
                  </div>
                  <div className="dd-field">
                    <label htmlFor="value">
                      {offerType === "shipping"
                        ? "Shipping off (%)"
                        : offerType === "bxgy"
                          ? "Discount on get items (%)"
                          : "Value"}
                    </label>
                    <input
                      id="value"
                      name={offerType === "shipping" ? undefined : "value"}
                      type="number"
                      className="dd-input"
                      min="0"
                      step="any"
                      value={value}
                      onChange={(e) => setValue(e.target.value)}
                      required={offerType !== "shipping"}
                      disabled={offerType === "shipping"}
                    />
                  </div>
                </div>

                <div className="dd-field">
                  <label htmlFor="title">Title</label>
                  <input
                    id="title"
                    name="title"
                    className="dd-input"
                    placeholder="e.g. Summer sale 20% off"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    required
                  />
                </div>

                {classType === "code" ? (
                  <div className="dd-field">
                    <label htmlFor="code">Discount code</label>
                    <input
                      id="code"
                      name="code"
                      className="dd-input"
                      placeholder="e.g. SAVE20"
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      required
                    />
                  </div>
                ) : null}

                {offerType === "shipping" ? (
                  <>
                    <p className="dd-section-title">Countries</p>
                    <div className="dd-field">
                      <div className="dd-segment">
                        <label>
                          <input
                            type="radio"
                            name="countryEligibilityUi"
                            value="all"
                            checked={countryEligibility === "all"}
                            onChange={() => {
                              setCountryEligibility("all");
                              setIncludeCountries([]);
                            }}
                          />
                          <span>All countries</span>
                        </label>
                        <label>
                          <input
                            type="radio"
                            name="countryEligibilityUi"
                            value="selected"
                            checked={countryEligibility === "selected"}
                            onChange={() => setCountryEligibility("selected")}
                          />
                          <span>Selected countries</span>
                        </label>
                      </div>
                    </div>

                    {countryEligibility === "selected" ? (
                      <div className="dd-field">
                        <div className="dd-search-browse">
                          <input
                            id="countrySearch"
                            className="dd-input"
                            placeholder="Search countries"
                            value={
                              countryBrowseOpen
                                ? countryModalSearch
                                : countrySearch
                            }
                            onChange={(e) => {
                              const q = e.target.value;
                              setCountrySearch(q);
                              if (!countryBrowseOpen) {
                                openCountryBrowse(q);
                              } else {
                                setCountryModalSearch(q);
                              }
                            }}
                            onFocus={() => {
                              if (!countryBrowseOpen) {
                                openCountryBrowse(countrySearch);
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="dd-browse-btn"
                            onClick={() => openCountryBrowse(countrySearch)}
                          >
                            Browse
                          </button>
                        </div>

                        {includeCountries.length > 0 ? (
                          <div className="dd-country-chips">
                            {selectedCountryMeta.map((country) => (
                              <span
                                key={country.code}
                                className="dd-country-chip"
                              >
                                <span className="dd-chip-text">
                                  <strong>{country.name}</strong>
                                  <small>{country.code}</small>
                                </span>
                                <button
                                  type="button"
                                  aria-label={`Remove ${country.name}`}
                                  onClick={() => removeCountry(country.code)}
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                        ) : (
                          <div
                            className="dd-customer-empty"
                            style={{ marginTop: 8 }}
                          >
                            No countries selected yet. Use Browse to add some.
                          </div>
                        )}
                      </div>
                    ) : null}
                  </>
                ) : null}

                <p className="dd-section-title">Customer eligibility</p>

                <div className="dd-field">
                  <label>Who can use this discount?</label>
                  <div className="dd-segment">
                    <label>
                      <input
                        type="radio"
                        name="customerEligibilityUi"
                        value="all"
                        checked={customerEligibility === "all"}
                        onChange={() => {
                          setCustomerEligibility("all");
                          setIncludeCustomers([]);
                        }}
                      />
                      <span>All customers</span>
                    </label>
                    <label>
                      <input
                        type="radio"
                        name="customerEligibilityUi"
                        value="specific"
                        checked={customerEligibility === "specific"}
                        onChange={() => setCustomerEligibility("specific")}
                      />
                      <span>Specific customers</span>
                    </label>
                  </div>
                </div>

                {customerEligibility === "specific" ? (
                  <div className="dd-field">
                    <div className="dd-search-browse">
                      <input
                        id="customerSearch"
                        className="dd-input"
                        placeholder="Search customers"
                        value={
                          customerBrowseOpen
                            ? customerModalSearch
                            : customerSearch
                        }
                        onChange={(e) => {
                          const q = e.target.value;
                          setCustomerSearch(q);
                          if (!customerBrowseOpen) {
                            openCustomerBrowse(q);
                          } else {
                            setCustomerModalSearch(q);
                          }
                        }}
                        onFocus={() => {
                          if (!customerBrowseOpen) {
                            openCustomerBrowse(customerSearch);
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="dd-browse-btn"
                        onClick={() => openCustomerBrowse(customerSearch)}
                      >
                        Browse
                      </button>
                    </div>

                    {includeCustomers.length > 0 ? (
                      <div className="dd-country-chips">
                        {selectedCustomerMeta.map((customer) => (
                          <span key={customer.id} className="dd-country-chip">
                            <span className="dd-chip-text">
                              <strong>
                                {customer.displayName || "Customer"}
                              </strong>
                              <small>{customer.email || "No email"}</small>
                            </span>
                            <button
                              type="button"
                              aria-label={`Remove ${customer.displayName || "customer"}`}
                              onClick={() => removeCustomer(customer.id)}
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div
                        className="dd-customer-empty"
                        style={{ marginTop: 8 }}
                      >
                        No customers selected yet. Use Browse to add some.
                      </div>
                    )}
                  </div>
                ) : null}

                <p className="dd-section-title">Products & collections</p>

                <div className="dd-field">
                  <div className="dd-picker-row">
                    <button
                      type="button"
                      className="dd-picker-btn"
                      onClick={() =>
                        onSelectResources(
                          "product",
                          includeProducts,
                          setIncludeProducts,
                        )
                      }
                    >
                      Include products
                    </button>
                    <span className="dd-picker-count">
                      {includeProducts.length} selected
                    </span>
                  </div>
                </div>

                <div className="dd-field">
                  <div className="dd-picker-row">
                    <button
                      type="button"
                      className="dd-picker-btn"
                      onClick={() =>
                        onSelectResources(
                          "product",
                          excludeProducts,
                          setExcludeProducts,
                        )
                      }
                    >
                      Exclude products
                    </button>
                    <span className="dd-picker-count">
                      {excludeProducts.length} selected
                    </span>
                  </div>
                </div>

                <div className="dd-field">
                  <div className="dd-picker-row">
                    <button
                      type="button"
                      className="dd-picker-btn"
                      onClick={() =>
                        onSelectResources(
                          "collection",
                          includeCollections,
                          setIncludeCollections,
                        )
                      }
                    >
                      Include collections
                    </button>
                    <span className="dd-picker-count">
                      {includeCollections.length} selected
                    </span>
                  </div>
                </div>

                <div className="dd-field">
                  <div className="dd-picker-row">
                    <button
                      type="button"
                      className="dd-picker-btn"
                      onClick={() =>
                        onSelectResources(
                          "collection",
                          excludeCollections,
                          setExcludeCollections,
                        )
                      }
                    >
                      Exclude collections
                    </button>
                    <span className="dd-picker-count">
                      {excludeCollections.length} selected
                    </span>
                  </div>
                </div>

                <p className="dd-section-title">Vendors & tags</p>

                <div className="dd-field">
                  <label htmlFor="vendors">Include vendors</label>
                  <input
                    id="vendors"
                    name="vendors"
                    className="dd-input"
                    placeholder="Brand A, Brand B"
                    value={vendors}
                    onChange={(e) => setVendors(e.target.value)}
                  />
                </div>

                <div className="dd-field">
                  <label htmlFor="excludeVendors">Exclude vendors</label>
                  <input
                    id="excludeVendors"
                    name="excludeVendors"
                    className="dd-input"
                    placeholder="Brand C"
                    value={excludeVendors}
                    onChange={(e) => setExcludeVendors(e.target.value)}
                  />
                </div>

                <div className="dd-field">
                  <label htmlFor="customerTags">Customer tags</label>
                  <input
                    id="customerTags"
                    name="customerTags"
                    className="dd-input"
                    placeholder="vip, wholesale"
                    value={customerTags}
                    onChange={(e) => setCustomerTags(e.target.value)}
                  />
                </div>

                <p className="dd-section-title">Cart requirements</p>

                <div className="dd-row-3">
                  <div className="dd-field">
                    <label htmlFor="minimumSubtotal">Min subtotal</label>
                    <input
                      id="minimumSubtotal"
                      name="minimumSubtotal"
                      type="number"
                      className="dd-input"
                      min="0"
                      step="any"
                      value={minimumSubtotal}
                      onChange={(e) => setMinimumSubtotal(e.target.value)}
                    />
                  </div>
                  <div className="dd-field">
                    <label htmlFor="maximumSubtotal">Max subtotal</label>
                    <input
                      id="maximumSubtotal"
                      name="maximumSubtotal"
                      type="number"
                      className="dd-input"
                      min="0"
                      step="any"
                      value={maximumSubtotal}
                      onChange={(e) => setMaximumSubtotal(e.target.value)}
                    />
                  </div>
                  <div className="dd-field">
                    <label htmlFor="minimumQuantity">Min quantity</label>
                    <input
                      id="minimumQuantity"
                      name="minimumQuantity"
                      type="number"
                      className="dd-input"
                      min="0"
                      step="1"
                      value={minimumQuantity}
                      onChange={(e) => setMinimumQuantity(e.target.value)}
                    />
                  </div>
                </div>

                <p className="dd-section-title">Item limits</p>

                <div className="dd-field">
                  <label htmlFor="maximumQuantity">
                    Max quantity (reject if over)
                  </label>
                  <input
                    id="maximumQuantity"
                    name="maximumQuantity"
                    type="number"
                    className="dd-input"
                    min="0"
                    step="1"
                    value={maximumQuantity}
                    onChange={(e) => setMaximumQuantity(e.target.value)}
                  />
                </div>

                <p className="dd-section-title">Maximum discount uses</p>

                <div className="dd-field">
                  <label htmlFor="usageLimitPerCoupon">
                    Total times this code can be used
                  </label>
                  <input
                    id="usageLimitPerCoupon"
                    name="usageLimitPerCoupon"
                    type="number"
                    className="dd-input"
                    min="0"
                    step="1"
                    placeholder="Leave 0 for unlimited"
                    value={usageLimitPerCoupon}
                    onChange={(e) => setUsageLimitPerCoupon(e.target.value)}
                  />
                </div>

                <div className="dd-field">
                  <label className="dd-check">
                    <input
                      type="checkbox"
                      checked={Number(usageLimitPerUser) > 0}
                      onChange={(e) =>
                        setUsageLimitPerUser(e.target.checked ? "1" : "0")
                      }
                    />
                    <input
                      type="hidden"
                      name="usageLimitPerUser"
                      value={usageLimitPerUser}
                    />
                    <span>Limit to one use per customer</span>
                  </label>
                </div>

                <p className="dd-section-title">Schedule</p>

                <div className="dd-row">
                  <div className="dd-field">
                    <label htmlFor="startDate">Start date</label>
                    <input
                      id="startDate"
                      name="startDate"
                      type="date"
                      className="dd-input"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                    />
                  </div>
                  <div className="dd-field">
                    <label htmlFor="endDate">End date</label>
                    <input
                      id="endDate"
                      name="endDate"
                      type="date"
                      className="dd-input"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                    />
                  </div>
                </div>

                <button type="submit" className="dd-submit" disabled={isLoading}>
                  {isLoading ? "Creating..." : "Create discount"}
                </button>
                <p className="dd-hint">
                  All selected conditions are saved on the coupon metafield and
                  used by your Shopify Function at checkout. Leave a field at 0
                  or empty to skip that rule.
                </p>
              </fetcher.Form>
            )}
          </div>
        </aside>
      </div>

      {customerBrowseOpen ? (
        <div
          className="dd-modal-backdrop"
          onClick={() => setCustomerBrowseOpen(false)}
        >
          <div
            className="dd-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="customer-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dd-modal-header">
              <h3 id="customer-modal-title">Add customers</h3>
              <button
                type="button"
                className="dd-modal-close"
                aria-label="Close"
                onClick={() => setCustomerBrowseOpen(false)}
              >
                ×
              </button>
            </div>
            <div className="dd-modal-body">
              <input
                className="dd-input"
                placeholder="Search customers"
                value={customerModalSearch}
                onChange={(e) => setCustomerModalSearch(e.target.value)}
                style={{ marginBottom: 10 }}
                autoFocus
              />
              <div className="dd-customer-box">
                {customersFetcher.state !== "idle" && !customersFetcher.data ? (
                  <div className="dd-customer-empty">Loading customers…</div>
                ) : allCustomers.length === 0 ? (
                  <div className="dd-customer-empty">
                    {customersFetcher.data?.error
                      ? customersFetcher.data.error
                      : "No customers found. Check the read_customers scope, then try again."}
                  </div>
                ) : filteredModalCustomers.length === 0 ? (
                  <div className="dd-customer-empty">
                    No customers match your search.
                  </div>
                ) : (
                  <div className="dd-customer-list" style={{ maxHeight: 360 }}>
                    {filteredModalCustomers.map((customer) => (
                      <label key={customer.id} className="dd-customer-item">
                        <input
                          type="checkbox"
                          checked={customerDraft.includes(customer.id)}
                          onChange={() => toggleCustomerDraft(customer.id)}
                        />
                        <span>
                          <strong>{customer.displayName || "Customer"}</strong>
                          <span>{customer.email || "No email"}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="dd-modal-footer">
              <button
                type="button"
                className="dd-modal-cancel"
                onClick={() => setCustomerBrowseOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="dd-modal-add"
                disabled={customerDraft.length === 0}
                onClick={addDraftCustomers}
              >
                Add
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {countryBrowseOpen ? (
        <div
          className="dd-modal-backdrop"
          onClick={() => setCountryBrowseOpen(false)}
        >
          <div
            className="dd-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="country-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dd-modal-header">
              <h3 id="country-modal-title">Add countries</h3>
              <button
                type="button"
                className="dd-modal-close"
                aria-label="Close"
                onClick={() => setCountryBrowseOpen(false)}
              >
                ×
              </button>
            </div>
            <div className="dd-modal-body">
              <input
                className="dd-input"
                placeholder="Search countries"
                value={countryModalSearch}
                onChange={(e) => setCountryModalSearch(e.target.value)}
                style={{ marginBottom: 10 }}
                autoFocus
              />
              <div className="dd-customer-box">
                {filteredModalCountries.length === 0 ? (
                  <div className="dd-customer-empty">
                    No countries match your search.
                  </div>
                ) : (
                  <div className="dd-customer-list" style={{ maxHeight: 360 }}>
                    {filteredModalCountries.map((country) => (
                      <label key={country.code} className="dd-customer-item">
                        <input
                          type="checkbox"
                          checked={countryDraft.includes(country.code)}
                          onChange={() => toggleCountryDraft(country.code)}
                        />
                        <span>
                          <strong>{country.name}</strong>
                          <span>{country.code}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="dd-modal-footer">
              <button
                type="button"
                className="dd-modal-cancel"
                onClick={() => setCountryBrowseOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="dd-modal-add"
                disabled={countryDraft.length === 0}
                onClick={addDraftCountries}
              >
                Add
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};

export function ErrorBoundary() {
  const error = useRouteError();
  // Auth redirects are Response/ErrorResponse — let Shopify boundary handle those.
  // Other errors (e.g. GraphQL) should not crash the boundary itself.
  if (
    error &&
    (error.constructor?.name === "ErrorResponse" ||
      error.constructor?.name === "ErrorResponseImpl" ||
      error instanceof Response)
  ) {
    return boundary.error(error);
  }

  return (
    <div style={{ padding: 32, fontFamily: "sans-serif" }}>
      <h1>Something went wrong</h1>
      <p>{error?.message || "Unexpected error loading the app."}</p>
    </div>
  );
}
