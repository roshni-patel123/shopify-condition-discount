import { authenticate } from "../models/shopify.server";
import {
  isParentDiscountTitle,
  parentKindFromTitle,
  parentKindForOfferType,
  appendChildOffer,
  appendChildrenBatch,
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
import {
  parseDiscountCsv,
  rowToCreatePayload,
  fieldsToFormData,
} from "../models/discounts/csv";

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
        } catch {
          // Skip this parent if children cannot be loaded.
        }
        continue;
      }
      legacyDiscounts.push(enrichStandaloneDiscount(discount));
    }

    appDiscounts = [...childRows, ...legacyDiscounts];
  } catch (error) {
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

  // Create-only CSV import (automatic children + discount codes)
  if (intent === "importCsv") {
    const csvText = String(formData.get("csv") || "");
    const { rows } = parseDiscountCsv(csvText);
    if (!rows.length) {
      return { error: "CSV has no data rows. Download the sample CSV for the format." };
    }

    let defaultFunctionId = String(formData.get("functionId") || "").trim();
    if (!defaultFunctionId) {
      try {
        const fnResponse = await admin.graphql(
          `#graphql
          query ImportCsvFunctions {
            shopifyFunctions(first: 25) {
              nodes { id title apiType }
            }
          }
          `,
        );
        const fnJson = await fnResponse.json();
        const nodes = fnJson?.data?.shopifyFunctions?.nodes || [];
        const preferred =
          nodes.find((n) =>
            /migration-discount|discount-migration/i.test(n.title || ""),
          ) ||
          nodes.find((n) => /discount/i.test(n.apiType || "")) ||
          nodes[0];
        defaultFunctionId = preferred?.id || "";
      } catch {
        defaultFunctionId = "";
      }
    }

    if (!defaultFunctionId) {
      return {
        error:
          "No Shopify Function found. Deploy app functions, then try import again.",
      };
    }

    const errors = [];
    let imported = 0;
    let failed = 0;
    const MAX_ERRORS = 25;

    const automaticByKind = {
      [PARENT_KIND.CATALOG]: [],
      [PARENT_KIND.SHIPPING]: [],
    };

    const pushError = (rowNumber, message) => {
      failed += 1;
      if (errors.length < MAX_ERRORS) {
        errors.push({ row: rowNumber, message });
      }
    };

    // Pass 1: validate + build payloads; queue automatic; create codes immediately
    for (let i = 0; i < rows.length; i += 1) {
      const rowNumber = i + 2; // header is row 1
      const parsed = rowToCreatePayload(rows[i], rowNumber);
      if (!parsed.ok) {
        pushError(rowNumber, parsed.error.replace(/^Row \d+:\s*/, ""));
        continue;
      }

      const fields = parsed.fields;
      if (!fields.functionId) fields.functionId = defaultFunctionId;

      const rowForm = fieldsToFormData(fields);
      const offerType = String(fields.offerType || "product");

      if (
        fields.customerEligibility === "specific" &&
        parseJsonArray(fields.includeCustomers).length === 0
      ) {
        pushError(
          rowNumber,
          "Select at least one customer, or set customerEligibility to all.",
        );
        continue;
      }
      if (
        offerType === "shipping" &&
        fields.countryEligibility === "selected" &&
        parseJsonArray(fields.includeCountries).length === 0
      ) {
        pushError(
          rowNumber,
          "Select at least one country, or set countryEligibility to all.",
        );
        continue;
      }

      let collectionProducts;
      try {
        collectionProducts = await collectionProductsForForm(admin, rowForm);
      } catch (error) {
        pushError(
          rowNumber,
          error?.message || "Failed to resolve collection products.",
        );
        continue;
      }

      const rules = buildRulesFromFormData(rowForm, collectionProducts);

      if (fields.classType === "automatic") {
        const kind = parentKindForOfferType(offerType);
        const child = buildChildFromRules(fields.title, rules, {
          priority: parseNumber(fields.priority) || 10,
        });
        automaticByKind[kind].push({ rowNumber, child });
        continue;
      }

      // Code discount
      try {
        const discountClasses = discountClassesForOffer(offerType);
        const { startsAt, endsAt } = scheduleFromConditions(rules.conditions);
        const usageLimitPerCoupon = rules.conditions.usageLimitPerCoupon;
        const usageLimitPerUser = rules.conditions.usageLimitPerUser;
        const includeCustomers = rules.conditions.includeCustomers;
        const context =
          fields.customerEligibility === "specific" &&
          includeCustomers.length > 0
            ? { customers: { add: includeCustomers } }
            : { all: "ALL" };
        const nativeUsageLimits = {};
        if (usageLimitPerCoupon > 0) {
          nativeUsageLimits.usageLimit = usageLimitPerCoupon;
        }
        if (usageLimitPerUser > 0) {
          nativeUsageLimits.appliesOncePerCustomer = true;
        }

        const response = await admin.graphql(
          `#graphql
          mutation discountCodeAppCreate($codeAppDiscount: DiscountCodeAppInput!) {
            discountCodeAppCreate(codeAppDiscount: $codeAppDiscount) {
              codeAppDiscount { discountId }
              userErrors { field message }
            }
          }
          `,
          {
            variables: {
              codeAppDiscount: {
                title: fields.title,
                code: fields.code,
                functionId: fields.functionId,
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
        const json = await response.json();
        const result = json?.data?.discountCodeAppCreate;
        if (result?.userErrors?.length) {
          pushError(
            rowNumber,
            result.userErrors.map((e) => e.message).join("; "),
          );
        } else if (result?.codeAppDiscount?.discountId) {
          imported += 1;
        } else {
          pushError(rowNumber, "Failed to create discount code.");
        }
      } catch (error) {
        pushError(rowNumber, error?.message || "Failed to create discount code.");
      }
    }

    // Pass 2: batch automatic children by parent kind
    for (const kind of [PARENT_KIND.CATALOG, PARENT_KIND.SHIPPING]) {
      const queued = automaticByKind[kind];
      if (!queued.length) continue;
      try {
        const result = await appendChildrenBatch(
          admin,
          defaultFunctionId,
          kind,
          queued.map((q) => q.child),
          { delayMs: 150, allowCreateParent: true },
        );
        imported += result.created?.length || 0;
        const batchFailed = result.failed || [];
        for (let fi = 0; fi < batchFailed.length; fi += 1) {
          const fail = batchFailed[fi];
          const rowNumber =
            queued[fi]?.rowNumber ||
            queued.find((q) => q.child?.title === fail.child?.title)
              ?.rowNumber ||
            0;
          pushError(
            rowNumber || 0,
            fail.message || "Failed to create automatic discount.",
          );
        }
      } catch (error) {
        const msg = error?.message || "Failed to create automatic discounts.";
        for (const item of queued) {
          pushError(item.rowNumber, msg);
        }
      }
    }

    const message =
      failed === 0
        ? `Imported ${imported} discount(s).`
        : `Imported ${imported} discount(s); ${failed} failed.`;

    return {
      success: imported > 0,
      imported,
      failed,
      message,
      errors,
      clearForm: false,
    };
  }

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
