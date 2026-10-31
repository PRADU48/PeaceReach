import Link from "next/link";
import Head from "next/head";

export default function Custom404() {
  return (
    <>
      <Head>
        <title>Page Not Found | PaceReach</title>
        <meta name="description" content="The page you requested could not be found on PaceReach." />
      </Head>
      <main className="app-shell not-found-shell">
        <section className="not-found-card">
          <div className="not-found-mark-wrap" aria-hidden="true" style={{ display: "flex", justifyContent: "center", marginBottom: "1.5rem" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="not-found-mark" src="/pacereach-symbol.svg" alt="PaceReach Logo" width={80} height={80} />
          </div>

          <p className="landing-kicker not-found-code">404</p>
          <h1 className="not-found-title">Page not found</h1>
          <p className="muted not-found-copy">
            The page you tried to open does not exist. Return home or head straight to your dashboard.
          </p>

          <div className="not-found-actions">
            <Link href="/" className="landing-primary-cta">
              Go Home
            </Link>
            <Link href="/dashboard" className="ghost-button">
              Dashboard
            </Link>
          </div>

          <p className="not-found-footnote" style={{ marginTop: "2rem" }}>PaceReach keeps the path simple and the layout centered.</p>
        </section>
      </main>
    </>
  );
}
