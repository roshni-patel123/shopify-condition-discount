import { authenticate } from "../models/shopify.server";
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
} from "../models/discounts/parentEngine.server";
import {
  enrichStandaloneDiscount,
  buildRulesFromFormData,
  discountClassesForOffer,
  scheduleFromConditions,
  parseNumber,
  parseJsonArray,
} from "../models/discounts/rules";
import {
  fetchProductIdsFromCollections,
  repairDiscountCollectionMetafields,
} from "../models/discounts/collectionRepair.server";

async function collectionProductsForForm(admin, formData) {
  const includeCollections = parseJsonArray(formData.get("includeCollections"));
  const excludeCollections = parseJsonArray(formData.get("excludeCollections"));
  return {
    includeCollectionProductIds: await fetchProductIdsFromCollections(
      admin,
      includeCollections,
    ),
    excludeCollectionProductIds: await fetchProductIdsFromCollections(
      admin,
      excludeCollections,
    ),
  };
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
      console.error(
        "GraphQL errors:",
        JSON.stringify(responseJson.errors, null, 2),
      );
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
      console.error(
        "GraphQL error details:",
        JSON.stringify(graphQLErrors, null, 2),
      );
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

    const collectionProducts = await collectionProductsForForm(admin, formData);
    const rules = buildRulesFromFormData(formData, collectionProducts);
    const discountClasses = discountClassesForOffer(offerType);
    const { startsAt, endsAt } = scheduleFromConditions(rules.conditions);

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
    const discountType = formData.get("discountType");
    const value = formData.get("value");
    if (!title || !discountType || !value) {
      return { error: "Please fill in all required fields." };
    }

    const collectionProducts = await collectionProductsForForm(admin, formData);
    const rules = buildRulesFromFormData(formData, collectionProducts);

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

  const collectionProducts = await collectionProductsForForm(admin, formData);
  const rules = buildRulesFromFormData(formData, collectionProducts);

  const includeCustomers = rules.conditions.includeCustomers;
  const customerEligibility = String(
    formData.get("customerEligibility") || "all",
  );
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

  const discountClasses = discountClassesForOffer(offerType);

  const usageLimitPerCoupon = rules.conditions.usageLimitPerCoupon;
  const usageLimitPerUser = rules.conditions.usageLimitPerUser;

  const { startsAt, endsAt } = scheduleFromConditions(rules.conditions);
  const endsAtOptional = endsAt || undefined;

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
            ...(endsAtOptional ? { endsAt: endsAtOptional } : {}),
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
      if (
        /Catalog parents are full|parent shells are full|metafield chunks full/i.test(
          msg,
        )
      ) {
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
