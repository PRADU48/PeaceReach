import Image from "next/image";
import Link from "next/link";

export default function NotFound() {
  return (
    <main className="app-shell not-found-shell">
      <section className="not-found-card">
        <div className="not-found-mark-wrap" aria-hidden>
          <Image className="not-found-mark" src="/pacereach-symbol.svg" alt="" width={96} height={96} />
        </div>

        <p className="landing-kicker not-found-code">404</p>
        <h1 className="not-found-title">This page drifted off.</h1>
        <p className="muted not-found-copy">
          The page you tried to open does not exist. Return home or head straight to the dashboard.
        </p>

        <div className="not-found-actions">
          <Link href="/" className="landing-primary-cta">
            Go home
          </Link>
          <Link href="/dashboard" className="ghost-button">
            Dashboard
          </Link>
        </div>

        <p className="not-found-footnote">PaceReach keeps the path simple and the layout centered.</p>
      </section>
    </main>
  );
}
