import { authenticate } from "../models/shopify.server";

/**
 * Shop customer tags for discount form browse/select.
 */
export const loader = async ({ request }) => {
  const { admin } = await authenticate.admin(request);

  try {
    const response = await admin.graphql(
      `#graphql
      query GetCustomerTags {
        shop {
          customerTags(first: 250) {
            edges {
              node
            }
          }
        }
      }
      `,
    );
    const json = await response.json();
    const tags = (json?.data?.shop?.customerTags?.edges || [])
      .map((edge) => edge?.node)
      .filter(Boolean)
      .sort((a, b) => String(a).localeCompare(String(b)));

    return {
      tags,
      error: json.errors?.[0]?.message || null,
    };
  } catch (error) {
    console.error("Customer tags route failed:", error?.message || error);
    return { tags: [], error: error?.message || "Failed to load customer tags" };
  }
};
