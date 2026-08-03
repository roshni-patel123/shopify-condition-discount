import { useRouteError } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { loader, action } from "../controllers/discounts.server";
import DiscountIndexPage from "../views/discounts/DiscountIndexPage";

export { loader, action };
export { HydrateFallback } from "../views/discounts/HydrateFallback";
export default DiscountIndexPage;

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
