import { authenticate } from "../models/shopify.server";

/**
 * Shopify customer segments for discount form browse/select.
 */
export const loader = async ({ request }) => {
  const { admin } = await authenticate.admin(request);

  try {
    const response = await admin.graphql(
      `#graphql
      query GetSegments {
        segments(first: 100) {
          nodes {
            id
            name
          }
        }
      }
      `,
    );
    const json = await response.json();
    const segments = (json?.data?.segments?.nodes || [])
      .filter((s) => s?.id && s?.name)
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));

    return {
      segments,
      error: json.errors?.[0]?.message || null,
    };
  } catch (error) {
    console.error("Segments route failed:", error?.message || error);
    return {
      segments: [],
      error: error?.message || "Failed to load customer segments",
    };
  }
};
