import { useRouteError } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { loader } from "../controllers/appShell.server";
import AppShell, { AppShellLoader } from "../views/app/AppShell";

export { loader };
export default AppShell;

export function HydrateFallback() {
  return <AppShellLoader />;
}

export function ErrorBoundary() {
  const error = useRouteError();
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

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
