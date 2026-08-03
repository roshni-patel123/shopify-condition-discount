import { authenticate } from "../models/shopify.server";

/**
 * Lightweight customers list for the create-discount form.
 * Loaded on demand so the app home is not blocked on startup.
 */
export const loader = async ({ request }) => {
  const { admin } = await authenticate.admin(request);

  try {
    const response = await admin.graphql(
      `#graphql
      query GetCustomers {
        customers(first: 50) {
          nodes {
            id
            displayName
            email
          }
        }
      }
      `,
    );
    const json = await response.json();
    return {
      customers: json?.data?.customers?.nodes || [],
      error: json.errors?.[0]?.message || null,
    };
  } catch (error) {
    console.error("Customers route failed:", error?.message || error);
    return { customers: [], error: error?.message || "Failed to load customers" };
  }
};
