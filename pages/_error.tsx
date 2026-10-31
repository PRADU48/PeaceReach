import { NextPageContext } from "next";
import Link from "next/link";
import Head from "next/head";

interface ErrorProps {
  statusCode?: number;
}

export default function ErrorPage({ statusCode }: ErrorProps) {
  return (
    <>
      <Head>
        <title>{statusCode ? `${statusCode} Error` : "Error"} | PaceReach</title>
      </Head>
      <main className="app-shell not-found-shell">
        <section className="not-found-card" role="alert">
          <div className="not-found-mark-wrap" aria-hidden="true" style={{ display: "flex", justifyContent: "center", marginBottom: "1.5rem" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="not-found-mark" src="/pacereach-symbol.svg" alt="PaceReach Logo" width={80} height={80} />
          </div>

          <p className="landing-kicker not-found-code">{statusCode || "ERROR"}</p>
          <h1 className="not-found-title">
            {statusCode === 404
              ? "Page not found"
              : "Something went wrong"}
          </h1>
          <p className="muted not-found-copy">
            {statusCode === 404
              ? "The page you tried to open does not exist. Return home or head straight to your dashboard."
              : "An unexpected error occurred while rendering this page. Please try again or return to your dashboard."}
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

ErrorPage.getInitialProps = ({ res, err }: NextPageContext) => {
  const statusCode = res ? res.statusCode : err ? err.statusCode : 404;
  return { statusCode };
};
