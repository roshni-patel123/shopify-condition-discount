export default function ConditionsGuidePage() {
  return (
    <div className="guide">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Fraunces:opsz,wght@9..144,600;9..144,700&display=swap');

        .guide {
          --ink: #1a2332;
          --ink-soft: #4a5568;
          --muted: #6b7a90;
          --line: #e4e9f0;
          --surface: #ffffff;
          --canvas: #f3f6f9;
          --accent: #0f766e;
          --accent-soft: #e6f5f3;
          --radius: 14px;
          --shadow: 0 1px 2px rgba(26, 35, 50, 0.04), 0 8px 24px rgba(26, 35, 50, 0.06);

          font-family: "Plus Jakarta Sans", system-ui, sans-serif;
          color: var(--ink);
          background:
            radial-gradient(1100px 480px at 0% -10%, #d8efe9 0%, transparent 55%),
            radial-gradient(900px 400px at 100% 0%, #dde7f5 0%, transparent 50%),
            var(--canvas);
          min-height: 100vh;
          padding: 28px 28px 48px;
          box-sizing: border-box;
        }

        .guide *, .guide *::before, .guide *::after { box-sizing: border-box; }

        .guide-hero {
          margin-bottom: 24px;
          animation: guide-rise 0.45s ease-out both;
        }

        .guide-kicker {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          margin: 0 0 10px;
          font-size: 0.75rem;
          font-weight: 700;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: var(--accent);
        }

        .guide-kicker span {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: var(--accent);
        }

        .guide-hero h1 {
          margin: 0 0 10px;
          font-family: "Fraunces", Georgia, serif;
          font-size: clamp(1.8rem, 3vw, 2.3rem);
          font-weight: 700;
          letter-spacing: -0.02em;
          line-height: 1.15;
        }

        .guide-hero p {
          margin: 0;
          max-width: 40rem;
          color: var(--ink-soft);
          font-size: 0.98rem;
          line-height: 1.55;
        }

        .guide-grid {
          display: grid;
          grid-template-columns: 1.4fr 0.85fr;
          gap: 20px;
          align-items: start;
        }

        @media (max-width: 980px) {
          .guide { padding: 20px 16px 40px; }
          .guide-grid { grid-template-columns: 1fr; }
        }

        .guide-panel {
          background: var(--surface);
          border: 1px solid var(--line);
          border-radius: var(--radius);
          box-shadow: var(--shadow);
          overflow: hidden;
          animation: guide-rise 0.55s ease-out 0.08s both;
        }

        .guide-panel-head {
          padding: 18px 22px 14px;
          border-bottom: 1px solid var(--line);
        }

        .guide-panel-head h2 {
          margin: 0;
          font-size: 1.05rem;
          font-weight: 700;
        }

        .guide-panel-head p {
          margin: 4px 0 0;
          font-size: 0.82rem;
          color: var(--muted);
        }

        .guide-panel-body { padding: 18px 22px 22px; }

        .guide-steps {
          display: flex;
          flex-direction: column;
          gap: 12px;
        }

        .guide-step {
          display: grid;
          grid-template-columns: 42px 1fr;
          gap: 14px;
          padding: 14px;
          border: 1px solid var(--line);
          border-radius: 12px;
          background: linear-gradient(180deg, #fbfcfd 0%, #fff 100%);
          transition: border-color 0.2s ease, background 0.2s ease;
        }

        .guide-step:hover {
          border-color: #b7d4cf;
          background: var(--accent-soft);
        }

        .guide-step-num {
          width: 42px;
          height: 42px;
          border-radius: 12px;
          display: grid;
          place-items: center;
          background: var(--accent-soft);
          color: var(--accent);
          font-weight: 800;
          font-size: 0.9rem;
        }

        .guide-step h3 {
          margin: 0 0 4px;
          font-size: 0.98rem;
          font-weight: 700;
        }

        .guide-step p {
          margin: 0;
          color: var(--muted);
          font-size: 0.88rem;
          line-height: 1.5;
        }

        .guide-conditions {
          display: grid;
          gap: 10px;
        }

        .guide-condition {
          padding: 14px 14px;
          border-radius: 12px;
          border: 1px solid var(--line);
          background: #f8fafc;
        }

        .guide-condition strong {
          display: block;
          margin-bottom: 4px;
          color: var(--accent);
          font-size: 0.86rem;
        }

        .guide-condition span {
          color: var(--ink-soft);
          font-size: 0.86rem;
          line-height: 1.45;
        }

        .guide-aside {
          display: flex;
          flex-direction: column;
          gap: 14px;
          animation: guide-rise 0.6s ease-out 0.12s both;
        }

        .guide-tip {
          background: var(--accent-soft);
          border: 1px solid #b7d4cf;
          border-radius: var(--radius);
          padding: 18px 18px;
        }

        .guide-tip h3 {
          margin: 0 0 8px;
          font-size: 0.95rem;
          font-weight: 700;
        }

        .guide-tip p {
          margin: 0;
          color: var(--ink-soft);
          font-size: 0.88rem;
          line-height: 1.5;
        }

        .guide-cta {
          display: inline-flex;
          margin-top: 12px;
          text-decoration: none;
          color: #fff;
          background: var(--accent);
          font-weight: 700;
          font-size: 0.88rem;
          padding: 10px 14px;
          border-radius: 8px;
          transition: background 0.2s ease, transform 0.15s ease;
        }

        .guide-cta:hover {
          background: #0d9488;
          transform: translateY(-1px);
        }

        .guide-links {
          background: var(--surface);
          border: 1px solid var(--line);
          border-radius: var(--radius);
          box-shadow: var(--shadow);
          padding: 18px;
        }

        .guide-links h3 {
          margin: 0 0 10px;
          font-size: 0.95rem;
          font-weight: 700;
        }

        .guide-links a {
          display: block;
          color: var(--accent);
          font-weight: 600;
          font-size: 0.88rem;
          text-decoration: none;
          padding: 8px 0;
          border-bottom: 1px solid var(--line);
        }

        .guide-links a:last-child { border-bottom: none; }
        .guide-links a:hover { text-decoration: underline; }

        @keyframes guide-rise {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}</style>

      <header className="guide-hero">
        <p className="guide-kicker">
          <span />
          How it works
        </p>
        <h1>Multi-condition coupons, explained</h1>
        <p>
          Use one discount code (or automatic discount) with several rules at
          once—include/exclude products, collections, vendors, tags, and cart
          minimums—without creating separate coupons for each rule.
        </p>
      </header>

      <div className="guide-grid">
        <section className="guide-panel">
          <div className="guide-panel-head">
            <h2>Setup in 3 steps</h2>
            <p>Create once, then layer conditions on the discount page.</p>
          </div>
          <div className="guide-panel-body">
            <div className="guide-steps">
              <article className="guide-step">
                <div className="guide-step-num">1</div>
                <div>
                  <h3>Create the coupon</h3>
                  <p>
                    From Home, choose Discount code or Automatic, set title and
                    value, then create the campaign.
                  </p>
                </div>
              </article>
              <article className="guide-step">
                <div className="guide-step-num">2</div>
                <div>
                  <h3>Open Manage settings</h3>
                  <p>
                    On the Shopify discount page, configure every condition in
                    one place—products, collections, vendors, tags, and limits.
                  </p>
                </div>
              </article>
              <article className="guide-step">
                <div className="guide-step-num">3</div>
                <div>
                  <h3>Save and test at checkout</h3>
                  <p>
                    Shopify Functions evaluate all rules together, so one coupon
                    only applies when every matching condition is satisfied.
                  </p>
                </div>
              </article>
            </div>
          </div>
        </section>

        <aside className="guide-aside">
          <div className="guide-panel">
            <div className="guide-panel-head">
              <h2>Conditions you can combine</h2>
              <p>All of these can live on a single coupon.</p>
            </div>
            <div className="guide-panel-body">
              <div className="guide-conditions">
                <div className="guide-condition">
                  <strong>Products & collections</strong>
                  <span>Include or exclude specific products and collections.</span>
                </div>
                <div className="guide-condition">
                  <strong>Vendors & customer tags</strong>
                  <span>Target (or skip) brands and tagged customer groups.</span>
                </div>
                <div className="guide-condition">
                  <strong>Cart requirements</strong>
                  <span>Minimum/maximum subtotal and quantity thresholds.</span>
                </div>
                <div className="guide-condition">
                  <strong>Usage limits</strong>
                  <span>Cap how many items or how often the discount applies.</span>
                </div>
              </div>
            </div>
          </div>

          <div className="guide-tip">
            <h3>Ready to build one?</h3>
            <p>
              Go back to Home to create a discount, then use Manage to add all
              conditions on that same coupon.
            </p>
            <a className="guide-cta" href="/app">
              Back to Home
            </a>
          </div>

          <div className="guide-links">
            <h3>Helpful links</h3>
            <a
              href="https://shopify.dev/docs/apps/build/discounts"
              target="_blank"
              rel="noreferrer"
            >
              Shopify discount Functions
            </a>
            <a
              href="https://help.shopify.com/manual/discounts"
              target="_blank"
              rel="noreferrer"
            >
              Discounts in Shopify admin
            </a>
          </div>
        </aside>
      </div>
    </div>
  );
}
