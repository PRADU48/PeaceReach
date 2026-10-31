import Link from "next/link";
import Head from "next/head";

export default function Custom500() {
  return (
    <>
      <Head>
        <title>Internal Server Error | PaceReach</title>
        <meta name="description" content="An unexpected server error occurred on PaceReach." />
      </Head>
      <main className="app-shell not-found-shell">
        <section className="not-found-card" role="alert">
          <div className="not-found-mark-wrap" aria-hidden="true" style={{ display: "flex", justifyContent: "center", marginBottom: "1.5rem" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="not-found-mark" src="/pacereach-symbol.svg" alt="PaceReach Logo" width={80} height={80} />
          </div>

          <p className="landing-kicker not-found-code">500</p>
          <h1 className="not-found-title">Something went wrong</h1>
          <p className="muted not-found-copy">
            An unexpected error occurred on our server. Please try again or return to your dashboard.
          </p>

          <div className="not-found-actions">
            <button onClick={() => window.location.reload()} className="landing-primary-cta">
              Try again
            </button>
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
