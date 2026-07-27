import { redirect, Form, useLoaderData } from "react-router";
import { login } from "../../shopify.server";
import styles from "./styles.module.css";

export const loader = async ({ request }) => {
  const url = new URL(request.url);

  if (url.searchParams.get("shop")) {
    throw redirect(`/app?${url.searchParams.toString()}`);
  }

  return { showForm: Boolean(login) };
};

export default function App() {
  const { showForm } = useLoaderData();

  return (
    <div className={styles.page}>
      <div className={styles.shell}>
        <header className={styles.hero}>
          <p className={styles.brand}>
            <span className={styles.brandDot} />
            Condition Discount
          </p>
          <h1 className={styles.heading}>
            One coupon.
            <br />
            Many conditions.
          </h1>
          <p className={styles.tagline}>
            Build powerful multi-condition discounts in a single coupon—products,
            collections, vendors, tags, cart minimums, and usage limits—without
            stacking separate codes.
          </p>

          {showForm ? (
            <Form
              className={styles.form}
              method="post"
              action="/auth/login"
              reloadDocument
              target="_top"
            >
              <label className={styles.label}>
                <span className={styles.labelTitle}>Shop domain</span>
                <input
                  className={styles.input}
                  type="text"
                  name="shop"
                  placeholder="my-shop.myshopify.com"
                  autoComplete="off"
                />
              </label>
              <button className={styles.button} type="submit">
                Open app
              </button>
            </Form>
          ) : null}
        </header>

        <section className={styles.features}>
          <article className={styles.card}>
            <div className={styles.cardIcon} aria-hidden="true">
              01
            </div>
            <h2>Multiple rules, one code</h2>
            <p>
              Combine include/exclude products and collections, vendors, customer
              tags, and cart thresholds in a single discount.
            </p>
          </article>

          <article className={styles.card}>
            <div className={styles.cardIcon} aria-hidden="true">
              02
            </div>
            <h2>Code or automatic</h2>
            <p>
              Create coupon codes customers enter at checkout, or automatic
              discounts that apply when conditions match.
            </p>
          </article>

          <article className={styles.card}>
            <div className={styles.cardIcon} aria-hidden="true">
              03
            </div>
            <h2>Checkout-ready logic</h2>
            <p>
              Powered by Shopify Functions so your conditions run at checkout—
              fast, reliable, and merchant-friendly to manage.
            </p>
          </article>
        </section>

        <section className={styles.example}>
          <h2>Example coupon conditions</h2>
          <ul className={styles.exampleList}>
            <li>
              <strong>Include</strong> selected products or collections
            </li>
            <li>
              <strong>Exclude</strong> products, collections, or vendors
            </li>
            <li>
              <strong>Require</strong> minimum subtotal or quantity
            </li>
            <li>
              <strong>Limit</strong> by customer tags and usage caps
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
}
