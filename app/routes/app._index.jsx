import { useEffect, useMemo, useRef, useState } from "react";
import {
  useFetcher,
  useLoaderData,
  useNavigation,
  useRouteError,
} from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import {
  isParentDiscountTitle,
  parentKindFromTitle,
  parentKindForOfferType,
  appendChildOffer,
  loadParentRules,
  saveParentRules,
  buildChildFromRules,
  childrenToListRows,
  parseChildListId,
  PARENT_KIND,
} from "../discounts/parentEngine.server";

/** Attach rules from metafield onto a standalone (non-parent) discount list row. */
function enrichStandaloneDiscount(discount) {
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

      // Parent metafields hold children[] — do not flatten/repair as a single rule
      if (rules?.isParent || Array.isArray(rules?.children)) {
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
        discountNodes(first: 50, reverse: true, query: "type:app") {
          nodes {
            id
            metafield(namespace: "migration", key: "rules") {
              value
            }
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
    const mapped = discountNodes
      .filter(
        (node) =>
          node.discount &&
          node.discount.appDiscountType &&
          functionIds.includes(node.discount.appDiscountType.functionId),
      )
      .map((node) => ({
        id: node.id,
        metafieldValue: node.metafield?.value || "",
        ...node.discount,
      }));

    // AIOD-style list: show child offers from size-capped parents; hide parent shells.
    // Also keep any legacy one-Shopify-discount automatic/code offers.
    const childRows = [];
    const legacyDiscounts = [];

    for (const discount of mapped) {
      const isAuto = discount.__typename === "DiscountAutomaticApp";
      if (isAuto && isParentDiscountTitle(discount.title)) {
        try {
          const rules = await loadParentRules(admin, discount.id);
          const kind =
            parentKindFromTitle(discount.title) || PARENT_KIND.CATALOG;
          const parentActive =
            String(discount.status || "").toUpperCase() === "ACTIVE";
          const rows = childrenToListRows(
            { id: discount.id, title: discount.title, rules },
            kind,
          ).map((row) =>
            parentActive
              ? row
              : { ...row, status: "EXPIRED", enabled: false },
          );
          childRows.push(...rows);
        } catch (error) {
          console.error("Failed to load parent children:", discount.id, error);
        }
        continue;
      }
      legacyDiscounts.push(enrichStandaloneDiscount(discount));
    }

    appDiscounts = [...childRows, ...legacyDiscounts];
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
  const intent = String(formData.get("intent") || "");

  // Toggle / delete standalone Shopify discount nodes (code or legacy automatic)
  if (
    intent === "toggleNode" ||
    intent === "deleteNode" ||
    intent === "updateNode"
  ) {
    const nodeId = String(formData.get("discountNodeId") || "");
    const typename = String(formData.get("discountTypename") || "");
    const isCode = typename === "DiscountCodeApp";
    if (!nodeId) {
      return { error: "Missing discount id." };
    }

    if (intent === "deleteNode") {
      const mutation = isCode
        ? `#graphql
          mutation DeleteCode($id: ID!) {
            discountCodeDelete(id: $id) {
              deletedCodeDiscountId
              userErrors { field message code }
            }
          }`
        : `#graphql
          mutation DeleteAuto($id: ID!) {
            discountAutomaticDelete(id: $id) {
              deletedAutomaticDiscountId
              userErrors { field message code }
            }
          }`;
      const response = await admin.graphql(mutation, {
        variables: { id: nodeId },
      });
      const json = await response.json();
      const result = isCode
        ? json?.data?.discountCodeDelete
        : json?.data?.discountAutomaticDelete;
      if (result?.userErrors?.length) {
        return { error: result.userErrors.map((e) => e.message).join("; ") };
      }
      return { success: true, message: "Discount deleted." };
    }

    if (intent === "toggleNode") {
      const currentlyActive =
        String(formData.get("currentlyActive") || "") === "true";
      let mutation;
      if (isCode) {
        mutation = currentlyActive
          ? `#graphql
            mutation DeactivateCode($id: ID!) {
              discountCodeDeactivate(id: $id) {
                codeDiscountNode { id }
                userErrors { field message code }
              }
            }`
          : `#graphql
            mutation ActivateCode($id: ID!) {
              discountCodeActivate(id: $id) {
                codeDiscountNode { id }
                userErrors { field message code }
              }
            }`;
      } else {
        mutation = currentlyActive
          ? `#graphql
            mutation DeactivateAuto($id: ID!) {
              discountAutomaticDeactivate(id: $id) {
                automaticDiscountNode { id }
                userErrors { field message code }
              }
            }`
          : `#graphql
            mutation ActivateAuto($id: ID!) {
              discountAutomaticActivate(id: $id) {
                automaticDiscountNode { id }
                userErrors { field message code }
              }
            }`;
      }
      const response = await admin.graphql(mutation, {
        variables: { id: nodeId },
      });
      const json = await response.json();
      const result = currentlyActive
        ? isCode
          ? json?.data?.discountCodeDeactivate
          : json?.data?.discountAutomaticDeactivate
        : isCode
          ? json?.data?.discountCodeActivate
          : json?.data?.discountAutomaticActivate;
      if (result?.userErrors?.length) {
        return { error: result.userErrors.map((e) => e.message).join("; ") };
      }
      return {
        success: true,
        message: currentlyActive
          ? "Discount deactivated."
          : "Discount activated.",
      };
    }

    // updateNode — refresh title + migration.rules metafield
    const title = formData.get("title");
    const offerType = String(formData.get("offerType") || "product");
    const discountType = formData.get("discountType");
    const value = formData.get("value");
    if (!title || !discountType || !value) {
      return { error: "Please fill in all required fields." };
    }

    const parseCsv = (raw) =>
      String(raw || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    const parseJsonArray = (raw) => {
      try {
        const parsedJson = JSON.parse(String(raw || "[]"));
        return Array.isArray(parsedJson) ? parsedJson.filter(Boolean) : [];
      } catch {
        return [];
      }
    };
    const parseCsvOrJsonArray = (raw) => {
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
        // fall through
      }
      return parseCsv(raw).filter((v) => v && v !== "[]");
    };
    const parseSegmentList = (raw) => {
      try {
        const parsed = JSON.parse(String(raw || "[]"));
        if (!Array.isArray(parsed)) return [];
        return parsed
          .map((seg) => {
            if (typeof seg === "string") return { id: seg, name: seg };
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
    const selectedTags = parseCsvOrJsonArray(formData.get("customerTags"));

    const rules = {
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
        customerSegments: parseSegmentList(formData.get("customerSegments")),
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

    const discountClassesByOffer = {
      product: ["PRODUCT"],
      order: ["ORDER"],
      shipping: ["SHIPPING"],
      bxgy: ["PRODUCT"],
    };
    const discountClasses = discountClassesByOffer[offerType] || ["PRODUCT"];
    const startsAt = rules.conditions.startDate
      ? new Date(`${rules.conditions.startDate}T00:00:00`).toISOString()
      : new Date().toISOString();
    const endsAt = rules.conditions.endDate
      ? new Date(`${rules.conditions.endDate}T23:59:59`).toISOString()
      : null;

    const metafieldInput = {
      namespace: "migration",
      key: "rules",
      type: "json",
      value: JSON.stringify(rules),
    };

    if (isCode) {
      const response = await admin.graphql(
        `#graphql
        mutation UpdateCodeApp($id: ID!, $codeAppDiscount: DiscountCodeAppInput!) {
          discountCodeAppUpdate(id: $id, codeAppDiscount: $codeAppDiscount) {
            codeAppDiscount { discountId }
            userErrors { field message code }
          }
        }`,
        {
          variables: {
            id: nodeId,
            codeAppDiscount: {
              title: String(title),
              discountClasses,
              startsAt,
              ...(endsAt ? { endsAt } : {}),
              metafields: [metafieldInput],
            },
          },
        },
      );
      const json = await response.json();
      const result = json?.data?.discountCodeAppUpdate;
      if (result?.userErrors?.length) {
        return { error: result.userErrors.map((e) => e.message).join("; ") };
      }
    } else {
      const response = await admin.graphql(
        `#graphql
        mutation UpdateAutoApp($id: ID!, $automaticAppDiscount: DiscountAutomaticAppInput!) {
          discountAutomaticAppUpdate(id: $id, automaticAppDiscount: $automaticAppDiscount) {
            automaticAppDiscount { discountId }
            userErrors { field message code }
          }
        }`,
        {
          variables: {
            id: nodeId,
            automaticAppDiscount: {
              title: String(title),
              discountClasses,
              startsAt,
              ...(endsAt ? { endsAt } : {}),
              metafields: [metafieldInput],
            },
          },
        },
      );
      const json = await response.json();
      const result = json?.data?.discountAutomaticAppUpdate;
      if (result?.userErrors?.length) {
        return { error: result.userErrors.map((e) => e.message).join("; ") };
      }
    }

    return { success: true, message: "Discount updated.", clearForm: true };
  }

  // Toggle / delete / update child rules on parent metafield
  if (
    intent === "toggleChild" ||
    intent === "deleteChild" ||
    intent === "updateChild"
  ) {
    const listId = String(formData.get("childListId") || "");
    const parsed = parseChildListId(listId);
    if (!parsed) {
      return { error: "Invalid child discount id." };
    }

    const { parentId, childId } = parsed;
    const current = await loadParentRules(admin, parentId);
    const idx = current.children.findIndex((c) => c.id === childId);
    if (idx < 0) {
      return { error: "Child discount not found." };
    }

    if (intent === "deleteChild") {
      current.children.splice(idx, 1);
      await saveParentRules(admin, parentId, current);
      return { success: true, message: "Discount deleted." };
    }

    if (intent === "toggleChild") {
      const enabled = current.children[idx].enabled !== false;
      current.children[idx] = {
        ...current.children[idx],
        enabled: !enabled,
      };
      await saveParentRules(admin, parentId, current);
      return {
        success: true,
        message: enabled ? "Discount deactivated." : "Discount activated.",
      };
    }

    // updateChild — rebuild rules from the same form fields as create
    const title = formData.get("title");
    const offerType = String(formData.get("offerType") || "product");
    const discountType = formData.get("discountType");
    const value = formData.get("value");
    if (!title || !discountType || !value) {
      return { error: "Please fill in all required fields." };
    }

    const parseCsv = (raw) =>
      String(raw || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    const parseJsonArray = (raw) => {
      try {
        const parsedJson = JSON.parse(String(raw || "[]"));
        return Array.isArray(parsedJson) ? parsedJson.filter(Boolean) : [];
      } catch {
        return [];
      }
    };
    const parseCsvOrJsonArray = (raw) => {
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
    };
    const parseSegmentList = (raw) => {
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
      buyQuantity: Math.max(1, parseNumber(formData.get("buyQuantity")) || 1),
      getQuantity: Math.max(1, parseNumber(formData.get("getQuantity")) || 1),
      includeCollectionIds: includeCollections,
      excludeCollectionIds: excludeCollections,
      customerTagsUnion: parseCsvOrJsonArray(formData.get("customerTags")),
      conditions: {
        includeProducts: parseJsonArray(formData.get("includeProducts")),
        excludeProducts: parseJsonArray(formData.get("excludeProducts")),
        includeCollections,
        excludeCollections,
        includeCollectionProductIds,
        excludeCollectionProductIds,
        vendors: parseCsv(formData.get("vendors")),
        excludeVendors: parseCsv(formData.get("excludeVendors")),
        customerTags: parseCsvOrJsonArray(formData.get("customerTags")),
        customerSegments: parseSegmentList(formData.get("customerSegments")),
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

    const prev = current.children[idx];
    current.children[idx] = {
      ...buildChildFromRules(title, rules, {
        priority: parseNumber(formData.get("priority")) || prev.priority || 10,
      }),
      id: prev.id,
      enabled: prev.enabled !== false,
    };
    try {
      await saveParentRules(admin, parentId, current);
    } catch (error) {
      return {
        error:
          error?.message ||
          "Could not save — parent metafield would be too large for cart Functions.",
      };
    }
    return { success: true, message: "Discount updated.", clearForm: true };
  }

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

  const parseCsvOrJsonArray = (raw) => {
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
  };

  const parseSegmentList = (raw) => {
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

  const selectedTags = parseCsvOrJsonArray(formData.get("customerTags"));
  const selectedSegments = parseSegmentList(formData.get("customerSegments"));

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
    // Parent/child: append into Catalog / Catalog 2 chunks only (never Catalog 3+).
    try {
      const kind = parentKindForOfferType(offerType);
      const child = buildChildFromRules(title, rules, {
        priority: parseNumber(formData.get("priority")) || 10,
      });
      const result = await appendChildOffer(admin, functionId, kind, child, {
        // true = may create Catalog 2 when Catalog 1 chunks are full (hard-capped at 2)
        allowCreateParent: true,
      });
      return {
        success: true,
        message: result.createdParent
          ? "Automatic discount created (parent shell)."
          : "Automatic discount created.",
        childId: result.child.id,
        parentId: result.parent.id,
        clearForm: true,
      };
    } catch (error) {
      const msg = error?.message || "";
      if (/Catalog parents are full|parent shells are full|metafield chunks full/i.test(msg)) {
        return {
          error:
            "Both Catalog parents are full (2 parents × 3 metafield chunks). Delete unused offers to free space — Catalog 3+ will not be created.",
        };
      }
      if (/MAX_APP_DISCOUNTS|Limit of 25 automatic/i.test(msg)) {
        return {
          error:
            "Shopify allows max 25 active automatic discounts. Deactivate unused automatic discounts in Admin → Discounts, then try again.",
        };
      }
      return { error: msg || "Failed to create automatic discount." };
    }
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
  const tagsFetcher = useFetcher();
  const segmentsFetcher = useFetcher();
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
  const [customerTags, setCustomerTags] = useState([]);
  const [customerSegments, setCustomerSegments] = useState([]);
  const [priority, setPriority] = useState("10");
  const [editingChildListId, setEditingChildListId] = useState("");
  const [customerEligibility, setCustomerEligibility] = useState("all");
  const [includeCustomers, setIncludeCustomers] = useState([]);
  const [customerSearch, setCustomerSearch] = useState("");
  const [customerBrowseOpen, setCustomerBrowseOpen] = useState(false);
  const [customerDraft, setCustomerDraft] = useState([]);
  const [customerModalSearch, setCustomerModalSearch] = useState("");
  const [tagBrowseOpen, setTagBrowseOpen] = useState(false);
  const [tagDraft, setTagDraft] = useState([]);
  const [tagModalSearch, setTagModalSearch] = useState("");
  const [tagSearch, setTagSearch] = useState("");
  const [segmentBrowseOpen, setSegmentBrowseOpen] = useState(false);
  const [segmentDraft, setSegmentDraft] = useState([]);
  const [segmentModalSearch, setSegmentModalSearch] = useState("");
  const [segmentSearch, setSegmentSearch] = useState("");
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
  const [listTab, setListTab] = useState("automatic"); // automatic | code
  const [pageView, setPageView] = useState("list"); // list | form
  const [editingNodeId, setEditingNodeId] = useState("");
  const [editingNodeTypename, setEditingNodeTypename] = useState("");
  const [formKey, setFormKey] = useState(0);
  const [formBaseline, setFormBaseline] = useState("");
  const [confirmDialog, setConfirmDialog] = useState(null);
  const handledFetcherDataRef = useRef(null);
  const captureBaselineRef = useRef(false);

  const DISCOUNTS_PER_PAGE = 10;
  const isLoading = ["loading", "submitting"].includes(fetcher.state);
  const isEditing = Boolean(editingChildListId || editingNodeId);

  const formSnapshot = useMemo(() => {
    const normList = (arr) =>
      [...(arr || [])].map(String).filter(Boolean).sort();
    const normSegments = (arr) =>
      [...(arr || [])]
        .map((seg) =>
          typeof seg === "string"
            ? seg
            : String(seg?.id || seg?.name || ""),
        )
        .filter(Boolean)
        .sort();
    return JSON.stringify({
      title: String(title || ""),
      code: String(code || ""),
      classType,
      offerType,
      discountType,
      value: String(value || ""),
      buyQuantity: String(buyQuantity || "1"),
      getQuantity: String(getQuantity || "1"),
      priority: String(priority || "10"),
      includeProducts: normList(includeProducts),
      excludeProducts: normList(excludeProducts),
      includeCollections: normList(includeCollections),
      excludeCollections: normList(excludeCollections),
      vendors: String(vendors || "").trim(),
      excludeVendors: String(excludeVendors || "").trim(),
      customerTags: normList(customerTags),
      customerSegments: normSegments(customerSegments),
      customerEligibility,
      includeCustomers: normList(includeCustomers),
      countryEligibility,
      includeCountries: normList(includeCountries),
      minimumSubtotal: String(minimumSubtotal || "0"),
      maximumSubtotal: String(maximumSubtotal || "0"),
      minimumQuantity: String(minimumQuantity || "0"),
      maximumQuantity: String(maximumQuantity || "0"),
      usageLimitPerCoupon: String(usageLimitPerCoupon || "0"),
      usageLimitPerUser: String(usageLimitPerUser || "0"),
      startDate: String(startDate || ""),
      endDate: String(endDate || ""),
    });
  }, [
    title,
    code,
    classType,
    offerType,
    discountType,
    value,
    buyQuantity,
    getQuantity,
    priority,
    includeProducts,
    excludeProducts,
    includeCollections,
    excludeCollections,
    vendors,
    excludeVendors,
    customerTags,
    customerSegments,
    customerEligibility,
    includeCustomers,
    countryEligibility,
    includeCountries,
    minimumSubtotal,
    maximumSubtotal,
    minimumQuantity,
    maximumQuantity,
    usageLimitPerCoupon,
    usageLimitPerUser,
    startDate,
    endDate,
  ]);

  const isDirty = !isEditing || formSnapshot !== formBaseline;

  useEffect(() => {
    if (!captureBaselineRef.current) return;
    if (pageView !== "form" || !isEditing) return;
    captureBaselineRef.current = false;
    setFormBaseline(formSnapshot);
  }, [formSnapshot, pageView, isEditing]);

  const isAutomaticRow = (d) =>
    Boolean(d.isChild) || d.__typename === "DiscountAutomaticApp";
  const isCodeRow = (d) => d.__typename === "DiscountCodeApp";

  const automaticDiscounts = appDiscounts.filter(isAutomaticRow);
  const codeDiscounts = appDiscounts.filter(isCodeRow);
  const filteredDiscounts =
    listTab === "code" ? codeDiscounts : automaticDiscounts;

  const automaticActiveCount = automaticDiscounts.filter(
    (d) => (d.status || "").toLowerCase() === "active",
  ).length;
  const codeActiveCount = codeDiscounts.filter(
    (d) => (d.status || "").toLowerCase() === "active",
  ).length;

  const discountTotalPages = Math.max(
    1,
    Math.ceil(filteredDiscounts.length / DISCOUNTS_PER_PAGE),
  );
  const paginatedDiscounts = filteredDiscounts.slice(
    (discountPage - 1) * DISCOUNTS_PER_PAGE,
    discountPage * DISCOUNTS_PER_PAGE,
  );

  useEffect(() => {
    if (discountPage > discountTotalPages) {
      setDiscountPage(discountTotalPages);
    }
  }, [discountPage, discountTotalPages]);

  useEffect(() => {
    setDiscountPage(1);
  }, [listTab]);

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

  const allTags = tagsFetcher.data?.tags || [];
  const allSegments = segmentsFetcher.data?.segments || [];

  const openTagBrowse = (initialSearch = "") => {
    setTagDraft([...customerTags]);
    setTagModalSearch(initialSearch);
    setTagBrowseOpen(true);
    if (tagsFetcher.state === "idle" && !tagsFetcher.data) {
      tagsFetcher.load("/app/customer-tags");
    }
  };

  const toggleTagDraft = (tag) => {
    setTagDraft((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  };

  const addDraftTags = () => {
    setCustomerTags(tagDraft);
    setTagBrowseOpen(false);
    setTagSearch("");
  };

  const removeTag = (tag) => {
    setCustomerTags((prev) => prev.filter((t) => t !== tag));
  };

  const filteredModalTags = (() => {
    const q = tagModalSearch.trim().toLowerCase();
    if (!q) return allTags;
    return allTags.filter((tag) => String(tag).toLowerCase().includes(q));
  })();

  const openSegmentBrowse = (initialSearch = "") => {
    setSegmentDraft(customerSegments.map((s) => s.id));
    setSegmentModalSearch(initialSearch);
    setSegmentBrowseOpen(true);
    if (segmentsFetcher.state === "idle" && !segmentsFetcher.data) {
      segmentsFetcher.load("/app/segments");
    }
  };

  const toggleSegmentDraft = (segmentId) => {
    setSegmentDraft((prev) =>
      prev.includes(segmentId)
        ? prev.filter((id) => id !== segmentId)
        : [...prev, segmentId],
    );
  };

  const addDraftSegments = () => {
    const selected = allSegments.filter((s) => segmentDraft.includes(s.id));
    // Keep previously selected segments that may not be in the loaded page
    const extras = customerSegments.filter(
      (s) =>
        segmentDraft.includes(s.id) &&
        !selected.some((x) => x.id === s.id),
    );
    setCustomerSegments([...selected, ...extras]);
    setSegmentBrowseOpen(false);
    setSegmentSearch("");
  };

  const removeSegment = (segmentId) => {
    setCustomerSegments((prev) => prev.filter((s) => s.id !== segmentId));
  };

  const filteredModalSegments = (() => {
    const q = segmentModalSearch.trim().toLowerCase();
    if (!q) return allSegments;
    return allSegments.filter(
      (seg) =>
        String(seg.name).toLowerCase().includes(q) ||
        String(seg.id).toLowerCase().includes(q),
    );
  })();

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

  const resetFormFields = () => {
    setEditingChildListId("");
    setEditingNodeId("");
    setEditingNodeTypename("");
    setTitle("");
    setCode("");
    setOfferType("product");
    setDiscountType("percentage");
    setValue("10");
    setBuyQuantity("1");
    setGetQuantity("1");
    setPriority("10");
    setIncludeProducts([]);
    setExcludeProducts([]);
    setIncludeCollections([]);
    setExcludeCollections([]);
    setVendors("");
    setExcludeVendors("");
    setCustomerTags([]);
    setCustomerSegments([]);
    setCustomerEligibility("all");
    setIncludeCustomers([]);
    setCountryEligibility("all");
    setIncludeCountries([]);
    setMinimumSubtotal("0");
    setMaximumSubtotal("0");
    setMinimumQuantity("0");
    setMaximumQuantity("0");
    setUsageLimitPerCoupon("0");
    setUsageLimitPerUser("0");
    setStartDate("");
    setEndDate("");
    setFormKey((k) => k + 1);
    setFormBaseline("");
  };

  const requestLeaveForm = () => {
    if (pageView === "form" && isEditing && isDirty) {
      setConfirmDialog({
        title: "Unsaved changes",
        message: "You have unsaved changes. Leave without saving?",
        confirmLabel: "Leave",
        tone: "critical",
        onConfirm: () => goToList(),
      });
      return;
    }
    goToList();
  };

  const askDeleteDiscount = (discount) => {
    const isCode = discount.__typename === "DiscountCodeApp";
    const isChild = Boolean(discount.isChild);
    setConfirmDialog({
      title: isCode ? "Delete discount code" : "Delete automatic discount",
      message: isCode
        ? `Delete “${discount.title}”? This cannot be undone.`
        : `Delete “${discount.title}”? This cannot be undone.`,
      confirmLabel: "Delete",
      tone: "critical",
      onConfirm: () => {
        const data = isChild
          ? { intent: "deleteChild", childListId: discount.id }
          : {
              intent: "deleteNode",
              discountNodeId: discount.id,
              discountTypename: discount.__typename || "",
            };
        fetcher.submit(data, { method: "post" });
        shopify.toast.show(
          isCode ? "Deleting discount code…" : "Deleting discount…",
        );
      },
    });
  };

  const goToList = () => {
    resetFormFields();
    setPageView("list");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const openCreateForm = (preferredType) => {
    resetFormFields();
    const nextType =
      preferredType === "code" || preferredType === "automatic"
        ? preferredType
        : listTab === "code"
          ? "code"
          : "automatic";
    setClassType(nextType);
    setListTab(nextType === "code" ? "code" : "automatic");
    setPageView("form");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  useEffect(() => {
    if (!fetcher.data) return;
    if (handledFetcherDataRef.current === fetcher.data) return;
    handledFetcherDataRef.current = fetcher.data;

    if (fetcher.data.error) {
      shopify.toast.show(String(fetcher.data.error), { isError: true });
      return;
    }

    if (!fetcher.data.success) return;

    if (fetcher.data.redirectUrl) {
      shopify.toast.show("Discount created successfully!");
      goToList();
      window.open(fetcher.data.redirectUrl, "_top");
      return;
    }

    if (fetcher.data.message) {
      shopify.toast.show(fetcher.data.message);
    }

    // Leave edit mode after create/update (not after activate/deactivate/delete)
    if (
      fetcher.data.clearForm ||
      fetcher.data.childId ||
      /updated|created/i.test(String(fetcher.data.message || ""))
    ) {
      goToList();
    }
  }, [fetcher.data, shopify]);

  const loadDiscountIntoForm = (discount) => {
    const conditions = discount.conditions || {};
    const isCode = discount.__typename === "DiscountCodeApp";
    setFormKey((k) => k + 1);
    if (discount.isChild) {
      setEditingChildListId(discount.id);
      setEditingNodeId("");
      setEditingNodeTypename("");
      setClassType("automatic");
      setListTab("automatic");
    } else {
      setEditingChildListId("");
      setEditingNodeId(discount.id);
      setEditingNodeTypename(discount.__typename || "");
      setClassType(isCode ? "code" : "automatic");
      setListTab(isCode ? "code" : "automatic");
    }
    setTitle(discount.title || "");
    setCode(discount.codes?.nodes?.[0]?.code || "");
    setOfferType(discount.offerType || "product");
    setDiscountType(discount.discountType || "percentage");
    setValue(String(discount.value ?? "10"));
    setBuyQuantity(String(discount.buyQuantity ?? "1"));
    setGetQuantity(String(discount.getQuantity ?? "1"));
    setPriority(String(discount.priority ?? 10));
    setIncludeProducts(conditions.includeProducts || []);
    setExcludeProducts(conditions.excludeProducts || []);
    setIncludeCollections(
      conditions.includeCollections || discount.includeCollectionIds || [],
    );
    setExcludeCollections(
      conditions.excludeCollections || discount.excludeCollectionIds || [],
    );
    setVendors((conditions.vendors || []).join(", "));
    setExcludeVendors((conditions.excludeVendors || []).join(", "));
    setCustomerTags(
      Array.isArray(conditions.customerTags)
        ? conditions.customerTags.map(String).filter(Boolean)
        : [],
    );
    setCustomerSegments(
      Array.isArray(conditions.customerSegments)
        ? conditions.customerSegments
            .map((seg) =>
              typeof seg === "string"
                ? { id: seg, name: seg }
                : { id: seg?.id || seg?.name, name: seg?.name || seg?.id },
            )
            .filter((seg) => seg.id && seg.name)
        : [],
    );
    setIncludeCustomers(conditions.includeCustomers || []);
    setCustomerEligibility(
      (conditions.includeCustomers || []).length > 0 ? "specific" : "all",
    );
    setCountryEligibility(conditions.countryEligibility || "all");
    setIncludeCountries(conditions.includeCountries || []);
    setMinimumSubtotal(String(conditions.minimumSubtotal ?? "0"));
    setMaximumSubtotal(String(conditions.maximumSubtotal ?? "0"));
    setMinimumQuantity(String(conditions.minimumQuantity ?? "0"));
    setMaximumQuantity(String(conditions.maximumQuantity ?? "0"));
    setUsageLimitPerCoupon(String(conditions.usageLimitPerCoupon ?? "0"));
    setUsageLimitPerUser(String(conditions.usageLimitPerUser ?? "0"));
    setStartDate(conditions.startDate || "");
    setEndDate(conditions.endDate || "");
    captureBaselineRef.current = true;
    setPageView("form");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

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
          --ink: #12202e;
          --ink-soft: #3d4f63;
          --muted: #6a7c90;
          --line: #e2e8ef;
          --line-strong: #c9d4e0;
          --surface: #ffffff;
          --canvas: #eef3f7;
          --accent: #0b6e66;
          --accent-hover: #0a8a7f;
          --accent-soft: #e4f4f1;
          --accent-deep: #085750;
          --warn-bg: #fff6eb;
          --warn-ink: #9a4d12;
          --danger-bg: #fef1f1;
          --danger-ink: #b42318;
          --ok-bg: #e8f8f0;
          --ok-ink: #067647;
          --radius: 16px;
          --shadow: 0 1px 2px rgba(18, 32, 46, 0.04), 0 10px 28px rgba(18, 32, 46, 0.06);
          --shadow-sm: 0 1px 2px rgba(18, 32, 46, 0.05);

          font-family: "Plus Jakarta Sans", system-ui, sans-serif;
          color: var(--ink);
          background:
            radial-gradient(900px 380px at 8% -8%, rgba(11, 110, 102, 0.16), transparent 60%),
            radial-gradient(700px 320px at 96% 0%, rgba(59, 95, 140, 0.12), transparent 55%),
            linear-gradient(180deg, #f4f8fb 0%, var(--canvas) 42%, #e8eef4 100%);
          min-height: 100vh;
          padding: 26px 26px 52px;
          box-sizing: border-box;
        }

        .dd *, .dd *::before, .dd *::after { box-sizing: border-box; }

        .dd-hero {
          display: flex;
          align-items: stretch;
          justify-content: space-between;
          gap: 22px;
          margin-bottom: 22px;
          padding: 26px 28px;
          border-radius: 20px;
          border: 1px solid rgba(255,255,255,0.75);
          background:
            linear-gradient(135deg, rgba(255,255,255,0.94) 0%, rgba(232,244,241,0.9) 52%, rgba(236,242,250,0.92) 100%);
          box-shadow: var(--shadow);
          animation: dd-rise 0.45s ease-out both;
        }

        .dd-kicker {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          font-size: 0.72rem;
          font-weight: 800;
          letter-spacing: 0.1em;
          text-transform: uppercase;
          color: var(--accent);
          margin-bottom: 10px;
        }

        .dd-kicker span {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: var(--accent);
          box-shadow: 0 0 0 4px rgba(11, 110, 102, 0.18);
        }

        .dd-hero h1 {
          font-family: "Fraunces", Georgia, serif;
          font-size: clamp(1.7rem, 2.7vw, 2.15rem);
          font-weight: 700;
          line-height: 1.18;
          margin: 0 0 8px;
          color: var(--ink);
          letter-spacing: -0.025em;
        }

        .dd-hero p {
          margin: 0;
          max-width: 36rem;
          color: var(--ink-soft);
          font-size: 0.94rem;
          line-height: 1.55;
        }

        .dd-hero-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          margin-top: 16px;
        }

        .dd-stats {
          display: grid;
          grid-template-columns: repeat(2, minmax(112px, 1fr));
          gap: 10px;
          flex-shrink: 0;
          align-content: center;
          min-width: 280px;
        }

        .dd-stat {
          position: relative;
          overflow: hidden;
          background: rgba(255,255,255,0.9);
          border: 1px solid var(--line);
          border-radius: 14px;
          padding: 14px 14px 12px;
          box-shadow: var(--shadow-sm);
          animation: dd-rise 0.5s ease-out 0.08s both;
        }

        .dd-stat::before {
          content: "";
          position: absolute;
          left: 0;
          top: 0;
          bottom: 0;
          width: 3px;
          background: var(--accent);
        }

        .dd-stat:nth-child(2)::before { background: var(--ok-ink); }
        .dd-stat:nth-child(3)::before { background: #3b5f8c; }
        .dd-stat:nth-child(4)::before { background: #5b6b8c; }

        .dd-stat strong {
          display: block;
          font-size: 1.5rem;
          font-weight: 800;
          letter-spacing: -0.04em;
          color: var(--ink);
          line-height: 1.1;
        }

        .dd-stat span {
          display: block;
          margin-top: 4px;
          font-size: 0.7rem;
          font-weight: 700;
          color: var(--muted);
          text-transform: uppercase;
          letter-spacing: 0.05em;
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
          grid-template-columns: 1fr;
          gap: 20px;
          align-items: start;
          width: 100%;
          max-width: none;
        }

        .dd-grid--form,
        .dd-grid--list {
          max-width: none;
          margin: 0;
          width: 100%;
        }

        @media (max-width: 980px) {
          .dd { padding: 16px 14px 40px; }
          .dd-hero { flex-direction: column; padding: 20px; }
          .dd-stats { width: 100%; min-width: 0; }
        }

        .dd-panel {
          background: var(--surface);
          border: 1px solid var(--line);
          border-radius: var(--radius);
          box-shadow: var(--shadow);
          overflow: hidden;
          animation: dd-rise 0.55s ease-out 0.12s both;
          width: 100%;
        }

        .dd-panel--form {
          position: static;
          width: 100%;
        }

        .dd-panel-head {
          padding: 18px 20px 14px;
          border-bottom: 1px solid var(--line);
          background: linear-gradient(180deg, #fbfcfd 0%, #ffffff 100%);
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 12px;
        }

        .dd-panel-head-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          align-items: center;
          flex-shrink: 0;
        }

        .dd-btn-create {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          height: 40px;
          padding: 0 16px;
          border: none;
          border-radius: 11px;
          background: linear-gradient(180deg, var(--accent-hover) 0%, var(--accent) 100%);
          color: #fff;
          font: inherit;
          font-weight: 800;
          font-size: 0.88rem;
          cursor: pointer;
          box-shadow: 0 6px 16px rgba(11, 110, 102, 0.22);
          transition: transform 0.15s ease, box-shadow 0.15s ease, filter 0.15s ease;
        }

        .dd-btn-create:hover {
          transform: translateY(-1px);
          filter: brightness(1.03);
          box-shadow: 0 8px 20px rgba(11, 110, 102, 0.28);
        }

        .dd-btn-create--code {
          background: linear-gradient(180deg, #4a6f9c 0%, #3b5f8c 100%);
          box-shadow: 0 6px 16px rgba(47, 79, 122, 0.22);
        }

        .dd-btn-back {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          height: 36px;
          padding: 0 14px;
          border: 1px solid var(--line-strong);
          border-radius: 10px;
          background: #fff;
          color: var(--ink-soft);
          font: inherit;
          font-weight: 700;
          font-size: 0.82rem;
          cursor: pointer;
          transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
        }

        .dd-btn-back:hover {
          background: #f4f7fa;
          border-color: var(--accent);
          color: var(--accent-deep);
        }

        .dd-panel-head h2 {
          margin: 0;
          font-size: 1.08rem;
          font-weight: 800;
          letter-spacing: -0.02em;
        }

        .dd-panel-head p {
          margin: 5px 0 0;
          font-size: 0.82rem;
          color: var(--muted);
          line-height: 1.45;
          max-width: 36em;
        }

        .dd-panel-body { padding: 16px 18px 20px; }

        .dd-create-body {
          max-height: none;
          overflow: visible;
          width: 100%;
        }

        .dd-grid--form .dd-form {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 14px 20px;
          align-items: start;
        }

        .dd-grid--form .dd-form > input[type="hidden"] {
          display: none;
        }

        .dd-grid--form .dd-form > .dd-section-title,
        .dd-grid--form .dd-form > .dd-submit,
        .dd-grid--form .dd-form > .dd-hint,
        .dd-grid--form .dd-form > .dd-alert,
        .dd-grid--form .dd-form > .dd-page-btn,
        .dd-grid--form .dd-form > button.dd-page-btn {
          grid-column: 1 / -1;
        }

        .dd-grid--form .dd-form > .dd-field:has(.dd-segment),
        .dd-grid--form .dd-form > .dd-field:has(select#functionId),
        .dd-grid--form .dd-form > .dd-field:has(select#offerType),
        .dd-grid--form .dd-form > .dd-field:has(input#title),
        .dd-grid--form .dd-form > .dd-field:has(input#code),
        .dd-grid--form .dd-form > .dd-row,
        .dd-grid--form .dd-form > .dd-row-3 {
          grid-column: 1 / -1;
        }

        @media (max-width: 720px) {
          .dd-grid--form .dd-form {
            grid-template-columns: 1fr;
          }
        }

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
          display: inline-flex;
          align-items: center;
          justify-content: center;
          border: 1px solid var(--line-strong);
          background: #fff;
          color: var(--ink-soft);
          font: inherit;
          font-weight: 700;
          font-size: 0.78rem;
          line-height: 1;
          height: 34px;
          padding: 0 12px;
          border-radius: 9px;
          cursor: pointer;
          white-space: nowrap;
          transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
        }

        .dd-page-btn:hover:not(:disabled) {
          background: var(--accent-soft);
          border-color: var(--accent);
          color: var(--accent-deep);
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
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto;
          align-items: center;
          gap: 14px 16px;
          padding: 14px;
          border: 1px solid var(--line);
          border-radius: 14px;
          background: #fff;
          transition: border-color 0.2s ease, box-shadow 0.2s ease, transform 0.2s ease;
        }

        .dd-item:hover {
          border-color: #a9d0c9;
          box-shadow: 0 6px 18px rgba(11, 110, 102, 0.08);
          transform: translateY(-1px);
        }

        .dd-item-main { min-width: 0; }

        .dd-item-title {
          margin: 0 0 8px;
          font-size: 0.92rem;
          font-weight: 750;
          letter-spacing: -0.015em;
          line-height: 1.35;
          overflow-wrap: anywhere;
        }

        button.dd-item-title {
          display: block;
          width: 100%;
          text-align: left;
          border: none;
          background: transparent;
          padding: 0;
          color: var(--ink);
          cursor: pointer;
          font: inherit;
          font-size: 0.92rem;
          font-weight: 750;
          letter-spacing: -0.015em;
          line-height: 1.35;
        }

        button.dd-item-title:hover {
          color: var(--accent-deep);
          text-decoration: underline;
          text-underline-offset: 3px;
        }

        .dd-meta { display: flex; flex-wrap: wrap; gap: 6px; }

        .dd-chip {
          display: inline-flex;
          align-items: center;
          padding: 3px 8px;
          border-radius: 999px;
          font-size: 0.68rem;
          font-weight: 750;
          letter-spacing: 0.02em;
          background: #eef2f6;
          color: var(--ink-soft);
          text-transform: capitalize;
        }

        .dd-chip--code {
          background: #e7eef8;
          color: #2f4f7a;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: 0.7rem;
          font-weight: 700;
          letter-spacing: 0.04em;
          text-transform: none;
          border: 1px solid #c9d7ea;
        }

        .dd-chip--type {
          background: #eef2f6;
          color: var(--ink-soft);
        }

        .dd-chip--active { background: var(--ok-bg); color: var(--ok-ink); }
        .dd-chip--expired { background: var(--danger-bg); color: var(--danger-ink); }
        .dd-chip--scheduled { background: var(--warn-bg); color: var(--warn-ink); }

        .dd-item--code {
          border-color: #d5e0ef;
          background: linear-gradient(180deg, #f7faff 0%, #ffffff 70%);
        }

        .dd-item--code:hover {
          border-color: #9eb6d6;
          box-shadow: 0 6px 18px rgba(47, 79, 122, 0.1);
        }

        .dd-item--code .dd-manage {
          background: #3b5f8c;
          border-color: #3b5f8c;
        }

        .dd-item--code .dd-manage:hover {
          background: #2f4f7a;
          border-color: #2f4f7a;
          box-shadow: 0 4px 12px rgba(47, 79, 122, 0.28);
        }

        .dd-code-badge {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          margin: 0 0 8px;
          padding: 6px 10px;
          border-radius: 10px;
          background: #edf3fb;
          border: 1px dashed #b7c9e2;
          max-width: 100%;
        }

        .dd-code-badge-label {
          font-size: 0.64rem;
          font-weight: 800;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: #5a7396;
        }

        .dd-code-badge code {
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: 0.86rem;
          font-weight: 750;
          color: #243f66;
          letter-spacing: 0.06em;
          overflow-wrap: anywhere;
        }

        .dd-tabs--codes .dd-tab--active {
          color: #2f4f7a;
        }

        .dd-tabs--codes .dd-tab--active .dd-tab-count {
          background: #e7eef8;
          color: #2f4f7a;
        }

        .dd-input--code {
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-weight: 700;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          background: #f5f8fc;
          border-color: #c9d7ea;
        }

        .dd-input--code:focus {
          border-color: #3b5f8c;
          box-shadow: 0 0 0 3px rgba(59, 95, 140, 0.16);
        }

        .dd-field--code .dd-hint {
          margin-top: 6px;
        }

        .dd-segment--campaign {
          grid-template-columns: 1fr 1fr;
        }

        .dd-segment--campaign label:first-child input:checked + span {
          color: #2f4f7a;
        }

        .dd-segment--campaign label:last-child input:checked + span {
          color: var(--accent-deep);
        }

        .dd-manage {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
          text-decoration: none;
          color: #fff;
          font-weight: 700;
          font-size: 0.78rem;
          line-height: 1;
          height: 34px;
          padding: 0 12px;
          border-radius: 9px;
          border: 1px solid var(--accent);
          background: var(--accent);
          cursor: pointer;
          font-family: inherit;
          white-space: nowrap;
          transition: background 0.15s ease, box-shadow 0.15s ease;
        }

        .dd-manage:hover {
          background: var(--accent-hover);
          border-color: var(--accent-hover);
          color: #fff;
          box-shadow: 0 4px 12px rgba(11, 110, 102, 0.25);
        }

        .dd-item-actions {
          display: flex;
          flex-wrap: nowrap;
          gap: 6px;
          align-items: center;
          justify-content: flex-end;
        }

        .dd-item-actions form {
          margin: 0;
          display: inline-flex;
        }

        @media (max-width: 720px) {
          .dd-item { grid-template-columns: 1fr; }
          .dd-item-actions { justify-content: stretch; flex-wrap: wrap; }
          .dd-item-actions .dd-manage,
          .dd-item-actions .dd-page-btn { flex: 1; }
        }

        .dd-tabs {
          display: flex;
          gap: 6px;
          margin-bottom: 14px;
          padding: 5px;
          background: #e8eef4;
          border-radius: 12px;
        }

        .dd-tab {
          flex: 1;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          border: none;
          background: transparent;
          color: var(--ink-soft);
          font: inherit;
          font-size: 0.86rem;
          font-weight: 750;
          padding: 11px 12px;
          border-radius: 10px;
          cursor: pointer;
          transition: background 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;
        }

        .dd-tab:hover { color: var(--ink); }

        .dd-tab--active {
          background: #fff;
          color: var(--accent-deep);
          box-shadow: var(--shadow-sm);
        }

        .dd-tab-count {
          min-width: 24px;
          height: 22px;
          padding: 0 7px;
          border-radius: 999px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          background: rgba(18, 32, 46, 0.08);
          color: var(--ink-soft);
          font-size: 0.72rem;
          font-weight: 800;
        }

        .dd-tab--active .dd-tab-count {
          background: var(--accent-soft);
          color: var(--accent-deep);
        }

        .dd-page-btn--danger {
          color: var(--danger-ink);
          border-color: #f3c1c1;
        }

        .dd-page-btn--danger:hover:not(:disabled) {
          background: var(--danger-bg);
          border-color: #e8a4a4;
          color: var(--danger-ink);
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
          gap: 6px;
          padding: 4px;
          background: #e8eef4;
          border-radius: 11px;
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
          color: var(--accent-deep);
          box-shadow: var(--shadow-sm);
        }

        .dd-row {
          display: grid;
          grid-template-columns: 1.2fr 0.8fr;
          gap: 10px;
        }

        .dd-submit {
          margin-top: 6px;
          width: 100%;
          border: none;
          border-radius: 12px;
          padding: 14px 16px;
          background: linear-gradient(180deg, var(--accent-hover) 0%, var(--accent) 100%);
          color: #fff;
          font: inherit;
          font-weight: 800;
          font-size: 0.95rem;
          cursor: pointer;
          box-shadow: 0 8px 18px rgba(11, 110, 102, 0.22);
          transition: transform 0.15s ease, box-shadow 0.15s ease, filter 0.15s ease;
        }

        .dd-submit:hover:not(:disabled) {
          transform: translateY(-1px);
          filter: brightness(1.03);
          box-shadow: 0 10px 22px rgba(11, 110, 102, 0.28);
        }

        .dd-submit:disabled {
          opacity: 0.65;
          cursor: not-allowed;
          box-shadow: none;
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
          margin: 8px 0 0;
          padding: 10px 0 2px;
          border-top: 1px solid var(--line);
          font-size: 0.72rem;
          font-weight: 800;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: var(--muted);
        }

        .dd-picker-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
        }

        .dd-picker-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          border: 1px solid var(--line-strong);
          background: #fff;
          color: var(--accent-deep);
          font: inherit;
          font-weight: 700;
          font-size: 0.82rem;
          height: 36px;
          padding: 0 14px;
          border-radius: 10px;
          cursor: pointer;
          transition: background 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
        }

        .dd-picker-btn:hover:not(:disabled) {
          background: var(--accent-soft);
          border-color: var(--accent);
        }

        .dd-picker-count {
          font-size: 0.8rem;
          font-weight: 600;
          color: var(--muted);
          white-space: nowrap;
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

        .dd-modal--confirm {
          max-width: 420px;
        }

        .dd-modal-add--danger {
          background: var(--danger-ink);
          border-color: var(--danger-ink);
          color: #fff;
        }

        .dd-modal-add--danger:hover:not(:disabled) {
          filter: brightness(0.95);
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
          <h1>
            {pageView === "form"
              ? editingChildListId || editingNodeId
                ? "Edit your discount"
                : "Create a new discount"
              : "Build smarter discounts, faster"}
          </h1>
          <p>
            {pageView === "form"
              ? "Fill in the conditions below, then save. Use Back to return to your discount list."
              : "Create automatic offers and discount codes with products, collections, vendors, tags, and cart rules — then manage them from one clear list."}
          </p>
          <div className="dd-hero-actions">
            {pageView === "list" ? (
              <button
                type="button"
                className={`dd-btn-create ${listTab === "code" ? "dd-btn-create--code" : ""}`}
                onClick={() => openCreateForm()}
              >
                + Create discount
              </button>
            ) : (
              <button type="button" className="dd-btn-back" onClick={requestLeaveForm}>
                ← Back to list
              </button>
            )}
            {pageView === "list" ? (
              <syncFetcher.Form method="post">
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
            ) : null}
          </div>
          {syncFetcher.data?.synced ? (
            <p style={{ marginTop: 10, color: "var(--ok-ink)", fontSize: "0.85rem", fontWeight: 600 }}>
              {syncFetcher.data.message}
            </p>
          ) : null}
        </div>
        {pageView === "list" ? (
        <div className="dd-stats">
          <div className="dd-stat">
            <strong>{automaticDiscounts.length}</strong>
            <span>Automatic</span>
          </div>
          <div className="dd-stat">
            <strong>{automaticActiveCount}</strong>
            <span>Auto active</span>
          </div>
          <div className="dd-stat">
            <strong>{codeDiscounts.length}</strong>
            <span>Codes</span>
          </div>
          <div className="dd-stat">
            <strong>{codeActiveCount}</strong>
            <span>Codes active</span>
          </div>
        </div>
        ) : null}
      </header>

      {graphqlError ? (
        <div className="dd-alert dd-alert--danger">
          <strong>Could not load discount data</strong>
          {graphqlError}
        </div>
      ) : null}

      <div
        className={`dd-grid ${
          pageView === "form" ? "dd-grid--form" : "dd-grid--list"
        }`}
      >
        {pageView === "list" ? (
        <section className="dd-panel">
          <div className="dd-panel-head">
            <div>
              <h2>Your discounts</h2>
              <p>
                {listTab === "code"
                  ? "Discount codes customers enter at checkout. Edit, pause, or delete anytime."
                  : "Automatic offers applied at cart. Edit, pause, or delete anytime."}
              </p>
            </div>
            <div className="dd-panel-head-actions">
              <button
                type="button"
                className={`dd-btn-create ${listTab === "code" ? "dd-btn-create--code" : ""}`}
                onClick={() => openCreateForm()}
              >
                + Create discount
              </button>
            </div>
          </div>
          <div className="dd-panel-body">
            <div
              className={`dd-tabs ${listTab === "code" ? "dd-tabs--codes" : ""}`}
              role="tablist"
              aria-label="Discount type"
            >
              <button
                type="button"
                role="tab"
                aria-selected={listTab === "automatic"}
                className={`dd-tab ${listTab === "automatic" ? "dd-tab--active" : ""}`}
                onClick={() => {
                  setListTab("automatic");
                  setClassType("automatic");
                }}
              >
                Automatic
                <span className="dd-tab-count">
                  {automaticDiscounts.length}
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={listTab === "code"}
                className={`dd-tab ${listTab === "code" ? "dd-tab--active" : ""}`}
                onClick={() => {
                  setListTab("code");
                  setClassType("code");
                }}
              >
                Discount codes
                <span className="dd-tab-count">{codeDiscounts.length}</span>
              </button>
            </div>

            {filteredDiscounts.length === 0 ? (
              <div className="dd-empty">
                <div className="dd-empty-icon">%</div>
                <h3>
                  No {listTab === "code" ? "discount codes" : "automatic discounts"}{" "}
                  yet
                </h3>
                <p>
                  Click <strong>Create discount</strong> to add your first{" "}
                  {listTab === "code" ? "code" : "automatic"} offer.
                </p>
                <button
                  type="button"
                  className={`dd-btn-create ${listTab === "code" ? "dd-btn-create--code" : ""}`}
                  style={{ marginTop: 16 }}
                  onClick={() => openCreateForm()}
                >
                  + Create discount
                </button>
              </div>
            ) : (
              <>
                <div className="dd-list">
                  {paginatedDiscounts.map((discount) => {
                    const isChild = Boolean(discount.isChild);
                    const isCode = discount.__typename === "DiscountCodeApp";
                    const discountCode = isCode
                      ? discount.codes?.nodes?.[0]?.code
                      : null;
                    const status = (discount.status || "").toLowerCase();
                    const isActive =
                      status === "active" && discount.enabled !== false;

                    return (
                      <article
                        key={discount.id}
                        className={`dd-item ${isCode ? "dd-item--code" : ""}`}
                      >
                        <div className="dd-item-main">
                          <button
                            type="button"
                            className="dd-item-title"
                            onClick={() => loadDiscountIntoForm(discount)}
                            title="Open to update this discount"
                          >
                            {discount.title}
                          </button>
                          {isCode && discountCode ? (
                            <div className="dd-code-badge">
                              <span className="dd-code-badge-label">Code</span>
                              <code>{discountCode}</code>
                            </div>
                          ) : null}
                          <div className="dd-meta">
                            {!isCode ? (
                              <span className="dd-chip">Automatic</span>
                            ) : null}
                            {discount.offerType ? (
                              <span className="dd-chip dd-chip--type">
                                {discount.offerType}
                              </span>
                            ) : null}
                            {discount.value != null && discount.discountType ? (
                              <span className="dd-chip dd-chip--type">
                                {discount.discountType === "percentage"
                                  ? `${discount.value}%`
                                  : `$${discount.value}`}
                              </span>
                            ) : null}
                            <span
                              className={`dd-chip ${
                                isActive ? "dd-chip--active" : "dd-chip--expired"
                              }`}
                            >
                              {isActive
                                ? "Active"
                                : String(discount.status || "Inactive")
                                    .toLowerCase()
                                    .replace(/^\w/, (c) => c.toUpperCase())}
                            </span>
                          </div>
                        </div>
                        <div className="dd-item-actions">
                          <button
                            type="button"
                            className="dd-manage"
                            onClick={() => loadDiscountIntoForm(discount)}
                          >
                            Edit
                          </button>
                          {isChild ? (
                            <>
                              <fetcher.Form
                                method="post"
                                onSubmit={() => {
                                  shopify.toast.show(
                                    discount.enabled === false
                                      ? "Activating discount…"
                                      : "Deactivating discount…",
                                  );
                                }}
                              >
                                <input
                                  type="hidden"
                                  name="intent"
                                  value="toggleChild"
                                />
                                <input
                                  type="hidden"
                                  name="childListId"
                                  value={discount.id}
                                />
                                <button type="submit" className="dd-page-btn">
                                  {discount.enabled === false
                                    ? "Activate"
                                    : "Deactivate"}
                                </button>
                              </fetcher.Form>
                              <button
                                type="button"
                                className="dd-page-btn dd-page-btn--danger"
                                onClick={() => askDeleteDiscount(discount)}
                              >
                                Delete
                              </button>
                            </>
                          ) : (
                            <>
                              <fetcher.Form
                                method="post"
                                onSubmit={() => {
                                  shopify.toast.show(
                                    isActive
                                      ? "Deactivating discount…"
                                      : "Activating discount…",
                                  );
                                }}
                              >
                                <input
                                  type="hidden"
                                  name="intent"
                                  value="toggleNode"
                                />
                                <input
                                  type="hidden"
                                  name="discountNodeId"
                                  value={discount.id}
                                />
                                <input
                                  type="hidden"
                                  name="discountTypename"
                                  value={discount.__typename || ""}
                                />
                                <input
                                  type="hidden"
                                  name="currentlyActive"
                                  value={isActive ? "true" : "false"}
                                />
                                <button type="submit" className="dd-page-btn">
                                  {isActive ? "Deactivate" : "Activate"}
                                </button>
                              </fetcher.Form>
                              <button
                                type="button"
                                className="dd-page-btn dd-page-btn--danger"
                                onClick={() => askDeleteDiscount(discount)}
                              >
                                Delete
                              </button>
                            </>
                          )}
                        </div>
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
                        filteredDiscounts.length,
                      )}{" "}
                      of {filteredDiscounts.length}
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
        ) : (
        <aside className="dd-panel dd-panel--form">
          <div className="dd-panel-head">
            <div>
              <h2>
                {editingChildListId || editingNodeId
                  ? "Edit discount"
                  : classType === "code"
                    ? "Create discount code"
                    : "Create automatic discount"}
              </h2>
              <p>
                {editingChildListId || editingNodeId
                  ? isDirty
                    ? "Update conditions, then click Save changes."
                    : "No changes yet — edit a field to enable Save, or go back to the list."
                  : classType === "code"
                    ? "Customers enter this code at checkout. Usage limits and dates apply here."
                    : "Applies automatically at cart when conditions match."}
              </p>
            </div>
            <div className="dd-panel-head-actions">
              <button type="button" className="dd-btn-back" onClick={requestLeaveForm}>
                ← Back to list
              </button>
            </div>
          </div>
          <div className="dd-panel-body dd-create-body">
            {hasErrors ? (
              <div className="dd-alert dd-alert--danger" style={{ marginBottom: 14 }}>
                <strong>Could not save discount</strong>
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
              <fetcher.Form
                method="post"
                className="dd-form"
                key={formKey}
                onSubmit={(e) => {
                  if (isEditing && !isDirty) {
                    e.preventDefault();
                  }
                }}
              >
                {editingChildListId ? (
                  <>
                    <input type="hidden" name="intent" value="updateChild" />
                    <input
                      type="hidden"
                      name="childListId"
                      value={editingChildListId}
                    />
                  </>
                ) : editingNodeId ? (
                  <>
                    <input type="hidden" name="intent" value="updateNode" />
                    <input
                      type="hidden"
                      name="discountNodeId"
                      value={editingNodeId}
                    />
                    <input
                      type="hidden"
                      name="discountTypename"
                      value={editingNodeTypename}
                    />
                  </>
                ) : null}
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
                <input
                  type="hidden"
                  name="customerTags"
                  value={JSON.stringify(customerTags)}
                />
                <input
                  type="hidden"
                  name="customerSegments"
                  value={JSON.stringify(customerSegments)}
                />

                <div className="dd-field">
                  <label>Campaign type</label>
                  <div className="dd-segment dd-segment--campaign">
                    <label>
                      <input
                        type="radio"
                        name="classType"
                        value="code"
                        checked={classType === "code"}
                        disabled={Boolean(editingChildListId || editingNodeId)}
                        onChange={() => {
                          setClassType("code");
                          setListTab("code");
                        }}
                      />
                      <span>Discount code</span>
                    </label>
                    <label>
                      <input
                        type="radio"
                        name="classType"
                        value="automatic"
                        checked={classType === "automatic"}
                        disabled={Boolean(editingChildListId || editingNodeId)}
                        onChange={() => {
                          setClassType("automatic");
                          setListTab("automatic");
                        }}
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
                  <div className="dd-field dd-field--code">
                    <label htmlFor="code">Code customers will enter</label>
                    <input
                      id="code"
                      name="code"
                      className="dd-input dd-input--code"
                      placeholder="e.g. SAVE20"
                      value={code}
                      onChange={(e) => setCode(e.target.value.toUpperCase())}
                      required
                      disabled={Boolean(editingNodeId)}
                    />
                    <p className="dd-hint">
                      {editingNodeId
                        ? "Code string can’t be changed after create — update title and conditions instead."
                        : "Use letters and numbers. Shown in monospace so it’s easy to verify."}
                    </p>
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
                  <label>Customer tags</label>
                  <div className="dd-search-browse">
                    <input
                      className="dd-input"
                      placeholder="Search tags"
                      value={tagBrowseOpen ? tagModalSearch : tagSearch}
                      onChange={(e) => {
                        const q = e.target.value;
                        setTagSearch(q);
                        if (!tagBrowseOpen) {
                          openTagBrowse(q);
                        } else {
                          setTagModalSearch(q);
                        }
                      }}
                      onFocus={() => {
                        if (!tagBrowseOpen) openTagBrowse(tagSearch);
                      }}
                    />
                    <button
                      type="button"
                      className="dd-browse-btn"
                      onClick={() => openTagBrowse(tagSearch)}
                    >
                      Browse
                    </button>
                  </div>
                  {customerTags.length > 0 ? (
                    <div className="dd-country-chips">
                      {customerTags.map((tag) => (
                        <span key={tag} className="dd-country-chip">
                          <span className="dd-chip-text">
                            <strong>{tag}</strong>
                          </span>
                          <button
                            type="button"
                            aria-label={`Remove ${tag}`}
                            onClick={() => removeTag(tag)}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="dd-customer-empty" style={{ marginTop: 8 }}>
                      No tags selected. Use Browse to select customer tags.
                    </div>
                  )}
                  <p className="dd-hint">
                    Customer must have at least one of these tags (logged-in).
                  </p>
                </div>

                <div className="dd-field">
                  <label>Customer groups / segments</label>
                  <div className="dd-search-browse">
                    <input
                      className="dd-input"
                      placeholder="Search segments"
                      value={
                        segmentBrowseOpen ? segmentModalSearch : segmentSearch
                      }
                      onChange={(e) => {
                        const q = e.target.value;
                        setSegmentSearch(q);
                        if (!segmentBrowseOpen) {
                          openSegmentBrowse(q);
                        } else {
                          setSegmentModalSearch(q);
                        }
                      }}
                      onFocus={() => {
                        if (!segmentBrowseOpen) {
                          openSegmentBrowse(segmentSearch);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="dd-browse-btn"
                      onClick={() => openSegmentBrowse(segmentSearch)}
                    >
                      Browse
                    </button>
                  </div>
                  {customerSegments.length > 0 ? (
                    <div className="dd-country-chips">
                      {customerSegments.map((seg) => (
                        <span key={seg.id} className="dd-country-chip">
                          <span className="dd-chip-text">
                            <strong>{seg.name}</strong>
                          </span>
                          <button
                            type="button"
                            aria-label={`Remove ${seg.name}`}
                            onClick={() => removeSegment(seg.id)}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="dd-customer-empty" style={{ marginTop: 8 }}>
                      No segments selected. Use Browse to select Shopify
                      segments.
                    </div>
                  )}
                  <p className="dd-hint">
                    Selected Shopify customer segments (stored on the offer).
                    Tags above are used for checkout matching.
                  </p>
                </div>

                <div className="dd-field">
                  <label htmlFor="priority">Priority</label>
                  <input
                    id="priority"
                    name="priority"
                    type="number"
                    className="dd-input"
                    min="1"
                    step="1"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                  />
                  <p className="dd-hint">
                    Lower number runs first. Conditional offers beat catch‑all
                    “all products” tests (like TEST 12).
                  </p>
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

                <button
                  type="submit"
                  className="dd-submit"
                  disabled={isLoading || (isEditing && !isDirty)}
                  title={
                    isEditing && !isDirty
                      ? "No changes to save"
                      : undefined
                  }
                >
                  {isLoading
                    ? "Saving..."
                    : isEditing
                      ? isDirty
                        ? "Save changes"
                        : "No changes"
                      : classType === "code"
                        ? "Create discount code"
                        : "Create automatic discount"}
                </button>
                {isEditing ? (
                  <button
                    type="button"
                    className="dd-page-btn"
                    style={{ marginTop: 8, width: "100%" }}
                    onClick={requestLeaveForm}
                  >
                    {isDirty ? "Cancel" : "Back to list"}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="dd-page-btn"
                    style={{ marginTop: 8, width: "100%" }}
                    onClick={requestLeaveForm}
                  >
                    Cancel — back to list
                  </button>
                )}
                {isEditing && isDirty ? (
                  <p className="dd-hint" style={{ color: "var(--warn-ink)" }}>
                    You have unsaved changes — click Save changes to apply them.
                  </p>
                ) : null}
                <p className="dd-hint">
                  {classType === "code"
                    ? "Discount codes are real Shopify code discounts. They appear in Admin → Discounts and work at checkout when customers enter the code. Leave a field at 0 or empty to skip that rule."
                    : "Automatic offers are stored as children on Catalog / Shipping parents (metafield kept under ~8KB so Functions apply at cart & checkout). When a parent fills up, Catalog 2 / Shipping 2 is created automatically. Shopify still caps active automatic parent shells at 25. Leave a field at 0 or empty to skip that rule."}
                </p>
              </fetcher.Form>
            )}
          </div>
        </aside>
        )}
      </div>

      {confirmDialog ? (
        <div
          className="dd-modal-backdrop"
          onClick={() => setConfirmDialog(null)}
        >
          <div
            className="dd-modal dd-modal--confirm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dd-modal-header">
              <h3 id="confirm-modal-title">{confirmDialog.title}</h3>
              <button
                type="button"
                className="dd-modal-close"
                aria-label="Close"
                onClick={() => setConfirmDialog(null)}
              >
                ×
              </button>
            </div>
            <div className="dd-modal-body">
              <p style={{ margin: 0, color: "var(--ink-soft)", lineHeight: 1.5 }}>
                {confirmDialog.message}
              </p>
            </div>
            <div className="dd-modal-footer">
              <button
                type="button"
                className="dd-modal-cancel"
                onClick={() => setConfirmDialog(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={`dd-modal-add${
                  confirmDialog.tone === "critical"
                    ? " dd-modal-add--danger"
                    : ""
                }`}
                onClick={() => {
                  const action = confirmDialog.onConfirm;
                  setConfirmDialog(null);
                  action?.();
                }}
              >
                {confirmDialog.confirmLabel || "Confirm"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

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

      {tagBrowseOpen ? (
        <div
          className="dd-modal-backdrop"
          onClick={() => setTagBrowseOpen(false)}
        >
          <div
            className="dd-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="tag-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dd-modal-header">
              <h3 id="tag-modal-title">Select customer tags</h3>
              <button
                type="button"
                className="dd-modal-close"
                aria-label="Close"
                onClick={() => setTagBrowseOpen(false)}
              >
                ×
              </button>
            </div>
            <div className="dd-modal-body">
              <input
                className="dd-input"
                placeholder="Search tags"
                value={tagModalSearch}
                onChange={(e) => setTagModalSearch(e.target.value)}
                style={{ marginBottom: 10 }}
                autoFocus
              />
              <div className="dd-customer-box">
                {tagsFetcher.state !== "idle" && !tagsFetcher.data ? (
                  <div className="dd-customer-empty">Loading tags…</div>
                ) : allTags.length === 0 ? (
                  <div className="dd-customer-empty">
                    {tagsFetcher.data?.error
                      ? tagsFetcher.data.error
                      : "No customer tags found on this shop."}
                  </div>
                ) : filteredModalTags.length === 0 ? (
                  <div className="dd-customer-empty">
                    No tags match your search.
                  </div>
                ) : (
                  <div className="dd-customer-list" style={{ maxHeight: 360 }}>
                    {filteredModalTags.map((tag) => (
                      <label key={tag} className="dd-customer-item">
                        <input
                          type="checkbox"
                          checked={tagDraft.includes(tag)}
                          onChange={() => toggleTagDraft(tag)}
                        />
                        <span>
                          <strong>{tag}</strong>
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
                onClick={() => setTagBrowseOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="dd-modal-add"
                disabled={tagDraft.length === 0}
                onClick={addDraftTags}
              >
                Add
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {segmentBrowseOpen ? (
        <div
          className="dd-modal-backdrop"
          onClick={() => setSegmentBrowseOpen(false)}
        >
          <div
            className="dd-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="segment-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dd-modal-header">
              <h3 id="segment-modal-title">Select customer segments</h3>
              <button
                type="button"
                className="dd-modal-close"
                aria-label="Close"
                onClick={() => setSegmentBrowseOpen(false)}
              >
                ×
              </button>
            </div>
            <div className="dd-modal-body">
              <input
                className="dd-input"
                placeholder="Search segments"
                value={segmentModalSearch}
                onChange={(e) => setSegmentModalSearch(e.target.value)}
                style={{ marginBottom: 10 }}
                autoFocus
              />
              <div className="dd-customer-box">
                {segmentsFetcher.state !== "idle" && !segmentsFetcher.data ? (
                  <div className="dd-customer-empty">Loading segments…</div>
                ) : allSegments.length === 0 ? (
                  <div className="dd-customer-empty">
                    {segmentsFetcher.data?.error
                      ? segmentsFetcher.data.error
                      : "No segments found. Create segments in Shopify Admin → Customers → Segments."}
                  </div>
                ) : filteredModalSegments.length === 0 ? (
                  <div className="dd-customer-empty">
                    No segments match your search.
                  </div>
                ) : (
                  <div className="dd-customer-list" style={{ maxHeight: 360 }}>
                    {filteredModalSegments.map((seg) => (
                      <label key={seg.id} className="dd-customer-item">
                        <input
                          type="checkbox"
                          checked={segmentDraft.includes(seg.id)}
                          onChange={() => toggleSegmentDraft(seg.id)}
                        />
                        <span>
                          <strong>{seg.name}</strong>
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
                onClick={() => setSegmentBrowseOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="dd-modal-add"
                disabled={segmentDraft.length === 0}
                onClick={addDraftSegments}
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
