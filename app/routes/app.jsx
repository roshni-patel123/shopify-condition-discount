import { Outlet, useLoaderData, useNavigation, useRouteError } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";
import { authenticate } from "../shopify.server";

export const loader = async ({ request }) => {
  await authenticate.admin(request);

  // eslint-disable-next-line no-undef
  return { apiKey: process.env.SHOPIFY_API_KEY || "" };
};

function AppShellLoader() {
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
        background: "#fff",
      }}
    >
      <div style={{ textAlign: "center" }}>
        <div
          style={{
            width: 40,
            height: 40,
            margin: "0 auto 14px",
            borderRadius: "50%",
            border: "3px solid #d7ebe7",
            borderTopColor: "#0f766e",
            animation: "app-spin 0.8s linear infinite",
          }}
        />
        <div style={{ fontWeight: 700, color: "#0f172a" }}>
          Loading Condition Discount…
        </div>
        <div style={{ marginTop: 6, fontSize: "0.9rem", color: "#64748b" }}>
          Just a moment…
        </div>
        <style>{`@keyframes app-spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    </div>
  );
}

export function HydrateFallback() {
  return <AppShellLoader />;
}

export default function App() {
  const { apiKey } = useLoaderData();
  const navigation = useNavigation();
  const busy =
    navigation.state === "loading" || navigation.state === "submitting";

  return (
    <AppProvider embedded apiKey={apiKey}>
      <s-app-nav>
        <s-link href="/app">Home</s-link>
        <s-link href="/app/additional">How it works</s-link>
      </s-app-nav>
      {busy ? <AppShellLoader /> : <Outlet />}
    </AppProvider>
  );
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
