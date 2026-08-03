/**
 * Fetch all product IDs belonging to the given collections.
 */
export async function fetchProductIdsFromCollections(admin, collectionIds) {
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
export async function repairDiscountCollectionMetafields(
  admin,
  discountIds,
  { force = false } = {},
) {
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
