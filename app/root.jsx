import { Links, Meta, Outlet, Scripts, ScrollRestoration } from "react-router";

const splashStyles = `
  #app-splash {
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    background: #fff;
  }
  #app-splash .spin {
    width: 40px;
    height: 40px;
    margin: 0 auto 14px;
    border-radius: 50%;
    border: 3px solid #d7ebe7;
    border-top-color: #0f766e;
    animation: app-splash-spin 0.8s linear infinite;
  }
  #app-splash .label {
    font-weight: 700;
    color: #0f172a;
    text-align: center;
  }
  #app-splash .hint {
    margin-top: 6px;
    font-size: 0.9rem;
    color: #64748b;
    text-align: center;
  }
  @keyframes app-splash-spin {
    to { transform: rotate(360deg); }
  }
`;

function Splash({ message = "Loading Condition Discount…" }) {
  return (
    <div id="app-splash">
      <div>
        <div className="spin" />
        <div className="label">{message}</div>
        <div className="hint">Just a moment…</div>
      </div>
    </div>
  );
}

export function HydrateFallback() {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <style dangerouslySetInnerHTML={{ __html: splashStyles }} />
        <Meta />
        <Links />
      </head>
      <body>
        <Splash />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <link rel="preconnect" href="https://cdn.shopify.com/" />
        <link
          rel="stylesheet"
          href="https://cdn.shopify.com/static/fonts/inter/v4/styles.css"
        />
        <style dangerouslySetInnerHTML={{ __html: splashStyles }} />
        <Meta />
        <Links />
      </head>
      <body>
        <Outlet />
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}
