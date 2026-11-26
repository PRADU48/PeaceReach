import Link from "next/link";
import PricingCards from "@/components/pricing-cards";
import { FaqAccordion } from "@/components/faq-accordion";
import type { Metadata } from "next";
import { createPageMetadata } from "@/lib/metadata";
import { headers } from "next/headers";
import { PublicNav } from "@/components/public-nav";

export const metadata: Metadata = createPageMetadata({
  title: "Disciplined Cold Outreach via Native Gmail API",
  description:
    "PaceReach connects directly to your Google Workspace via OAuth. Send personalized cold email sequences with 40–50s pacing, automated warmup, and pre-flight deliverability checks.",
  path: "/"
});

export default async function Home() {
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <>
      <PublicNav />

      <main id="main-content" className="editorial-landing-shell">
        {/* =========================================================================
            SECTION 1: HERO
            ========================================================================= */}
        <section className="hero-editorial-section" aria-labelledby="hero-headline">
          <div className="hero-editorial-content">
            <div className="hero-badge-kicker">
              <span className="hero-kicker-dot" aria-hidden="true" />
              <span>Native Google Workspace Dispatch Engine</span>
            </div>

            <h1 id="hero-headline" className="hero-editorial-headline">
              Disciplined Cold Outreach for Founders Who Value Domain Reputation.
            </h1>

            <p className="hero-editorial-lead">
              PaceReach connects directly to your Google Workspace via OAuth, sending personalized email sequences through authentic mailbox APIs with 40–50s pacing, automated warmup, and pre-flight deliverability checks.
            </p>

            <div className="hero-cta-group">
              <Link href="/signup" className="hero-primary-button">
                Start Free Outreach →
              </Link>
              <a href="#architecture" className="hero-secondary-button">
                Explore Architecture ↓
              </a>
            </div>

            <div className="hero-trust-chips" aria-label="Core platform assurances">
              <span className="hero-chip">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12" /></svg>
                Native Gmail API Dispatch
              </span>
              <span className="hero-chip">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12" /></svg>
                No App Passwords
              </span>
              <span className="hero-chip">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12" /></svg>
                40–50s Randomized Pacing
              </span>
              <span className="hero-chip">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12" /></svg>
                Instant Stop on Reply
              </span>
            </div>
          </div>

          {/* =========================================================================
              SECTION 2: PRODUCT WORKSPACE PREVIEW (REALISTIC UI)
              ========================================================================= */}
          <div className="hero-preview-container" aria-label="PaceReach Workspace Interface Preview">
            <div className="workspace-preview-window">
              {/* Window Chrome */}
              <div className="window-chrome-bar">
                <div className="window-chrome-dots" aria-hidden="true">
                  <span className="window-dot" />
                  <span className="window-dot" />
                  <span className="window-dot" />
                </div>
                <div className="window-chrome-address">
                  app.yourcompany.com/dashboard
                </div>
                <div className="window-chrome-status">
                  <span className="status-indicator-dot" />
                  <span>OAuth Connected</span>
                </div>
              </div>

              {/* Workspace Header Strip */}
              <div className="workspace-preview-body">
                <div className="workspace-top-bar">
                  <div className="workspace-account-info">
                    <div className="workspace-account-avatar">F</div>
                    <div>
                      <div className="workspace-account-name">founder@company.com</div>
                      <div className="workspace-account-sub">Google Workspace · Primary Mailbox</div>
                    </div>
                  </div>
                  <div className="workspace-cap-badge">
                    <span className="cap-label">Safe Daily Capacity</span>
                    <span className="cap-val">50 / 250 Sent</span>
                  </div>
                </div>

                {/* Diagnostics Grid */}
                <div className="workspace-diagnostics-grid">
                  <div className="diagnostic-card">
                    <span className="diag-label">DNS Authentication</span>
                    <div className="diag-val success-color">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12" /></svg>
                      SPF, DKIM, DMARC Aligned
                    </div>
                    <span className="diag-note">Checked via live DNS</span>
                  </div>

                  <div className="diagnostic-card">
                    <span className="diag-label">Warmup Progression</span>
                    <div className="diag-val brand-color">
                      Stage 2: Early Ramp
                    </div>
                    <span className="diag-note">Account age: 6 days</span>
                  </div>

                  <div className="diagnostic-card">
                    <span className="diag-label">Dispatch Pacing</span>
                    <div className="diag-val">
                      40–50s Randomized
                    </div>
                    <span className="diag-note">Human-like send interval</span>
                  </div>
                </div>

                {/* Active Campaign Dispatch Row */}
                <div className="workspace-queue-preview">
                  <div className="queue-preview-header">
                    <span className="queue-title">Upcoming Queue Dispatch</span>
                    <span className="queue-badge-live">Next Send in 00:42</span>
                  </div>
                  <div className="queue-item-card">
                    <div className="queue-recipient-meta">
                      <span className="recipient-email">alex@venturecapital.io</span>
                      <span className="recipient-tag">Founder Sequence · Step 1 of 3</span>
                    </div>
                    <div className="queue-subject-preview">
                      <span className="preview-label">Subject:</span> quick question regarding outbound at Venture Capital
                    </div>
                    <div className="queue-body-snippet">
                      &ldquo;Hi Alex &mdash; noticed your sales expansion this quarter. We configured a direct Google Workspace dispatch protocol with automated follow-ups that stop the moment...&rdquo;
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* =========================================================================
            SECTION 3: HOW IT WORKS (3-STEP EDITORIAL FLOW)
            ========================================================================= */}
        <section id="how-it-works" className="editorial-section" aria-labelledby="how-it-works-title">
          <div className="section-header-editorial">
            <span className="section-kicker">3-Step Execution</span>
            <h2 id="how-it-works-title" className="section-title">
              Disciplined Outreach in Three Transparent Steps
            </h2>
            <p className="section-subtitle">
              No third-party SMTP relays, no complex port forwarding, and no opaque deliverability black boxes.
            </p>
          </div>

          <div className="workflow-steps-editorial">
            <div className="workflow-step-card">
              <span className="workflow-step-num">01</span>
              <h3 className="workflow-step-title">Connect Google Workspace</h3>
              <p className="workflow-step-desc">
                Authenticate your genuine Google Workspace mailbox in seconds through official OAuth 2.0. No risky plaintext app passwords or unverified relays required.
              </p>
            </div>

            <div className="workflow-step-card">
              <span className="workflow-step-num">02</span>
              <h3 className="workflow-step-title">Configure Campaign &amp; Pre-Flight</h3>
              <p className="workflow-step-desc">
                Import prospects with custom merge variables, compose multi-touch sequences, and let the pre-flight scanner flag spam trigger words before sending.
              </p>
            </div>

            <div className="workflow-step-card">
              <span className="workflow-step-num">03</span>
              <h3 className="workflow-step-title">Controlled Dispatch &amp; Safety</h3>
              <p className="workflow-step-desc">
                Messages dispatch directly from your authentic mailbox with 40–50s randomized intervals. Automated reply detection halts follow-ups immediately when a lead responds.
              </p>
            </div>
          </div>
        </section>

        {/* =========================================================================
            SECTION 4: TECHNICAL ARCHITECTURE (EDITORIAL SPLIT)
            ========================================================================= */}
        <section id="architecture" className="editorial-section" aria-labelledby="architecture-title">
          <div className="section-header-editorial">
            <span className="section-kicker">System Architecture</span>
            <h2 id="architecture-title" className="section-title">
              Why Native Mailbox Dispatch Outperforms Shared SMTP
            </h2>
            <p className="section-subtitle">
              PaceReach replaces shared SMTP relays with direct Google Workspace API execution to maintain authentic sender signals.
            </p>
          </div>

          <div className="architecture-split-grid">
            <div className="architecture-narrative-col">
              <div className="arch-point">
                <h3 className="arch-point-title">Shared Relays Contaminate IP Reputation</h3>
                <p className="arch-point-text">
                  Most cold email tools route thousands of customer emails through pooled SMTP relays. When one spammer flags an IP, all shared senders suffer placement degradation.
                </p>
              </div>

              <div className="arch-point">
                <h3 className="arch-point-title">Authentic OAuth Token Security</h3>
                <p className="arch-point-text">
                  PaceReach authenticates with Google using restricted OAuth tokens stored with AES-256 encryption. We never request full mailbox access&mdash;only minimal send permissions.
                </p>
              </div>

              <div className="arch-point">
                <h3 className="arch-point-title">Calibrated Volume &amp; Anti-Spam Guardrails</h3>
                <p className="arch-point-text">
                  By adhering strictly to realistic daily caps (50 on Lite, 250 on Starter) and randomized delay intervals, your sending pattern mimics a deliberate human sender.
                </p>
              </div>
            </div>

            {/* Architecture Pipeline Visualization */}
            <div className="architecture-flow-visual" aria-label="Architecture Signal Flow">
              <div className="arch-node">
                <div className="arch-node-badge">Control Layer</div>
                <div className="arch-node-name">PaceReach Orchestrator</div>
                <div className="arch-node-sub">Queue schedule &amp; pre-flight safety</div>
              </div>

              <div className="arch-flow-arrow" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19" /><polyline points="19 12 12 19 5 12" /></svg>
              </div>

              <div className="arch-node">
                <div className="arch-node-badge">Edge Worker</div>
                <div className="arch-node-name">Cloudflare Edge Dispatch</div>
                <div className="arch-node-sub">Distributed pacing &amp; webhook telemetry</div>
              </div>

              <div className="arch-flow-arrow" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19" /><polyline points="19 12 12 19 5 12" /></svg>
              </div>

              <div className="arch-node arch-node-highlight">
                <div className="arch-node-badge badge-burgundy">Google API</div>
                <div className="arch-node-name">Google Workspace API</div>
                <div className="arch-node-sub">Authentic mailbox transmission (OAuth 2.0)</div>
              </div>

              <div className="arch-flow-arrow" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19" /><polyline points="19 12 12 19 5 12" /></svg>
              </div>

              <div className="arch-node">
                <div className="arch-node-badge">Recipient</div>
                <div className="arch-node-name">Prospect Primary Inbox</div>
                <div className="arch-node-sub">Evaluated as genuine 1-on-1 human communication</div>
              </div>
            </div>
          </div>
        </section>

        {/* =========================================================================
            SECTION 5: SELECTED VERIFIED CAPABILITIES (ASYMMETRIC SHOWCASE)
            ========================================================================= */}
        <section id="capabilities" className="editorial-section" aria-labelledby="capabilities-title">
          <div className="section-header-editorial">
            <span className="section-kicker">Verified Capabilities</span>
            <h2 id="capabilities-title" className="section-title">
              Engineered Safeguards for Every Stage of Outreach
            </h2>
            <p className="section-subtitle">
              Every capability below reflects functioning code verified in the PaceReach platform.
            </p>
          </div>

          <div className="capabilities-asymmetric-grid">
            {/* Feature 1 */}
            <div className="capability-editorial-card">
              <div className="cap-icon-box">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" /><polyline points="22,6 12,13 2,6" /></svg>
              </div>
              <h3 className="cap-title">Direct Google Workspace Dispatch</h3>
              <p className="cap-desc">
                Dispatches each email directly through your authenticated Google mailbox using official OAuth 2.0 scopes, avoiding third-party SMTP server flags.
              </p>
            </div>

            {/* Feature 2 */}
            <div className="capability-editorial-card">
              <div className="cap-icon-box">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></svg>
              </div>
              <h3 className="cap-title">Randomized Pacing (40–50s)</h3>
              <p className="cap-desc">
                Calculates dynamic, non-uniform delays between consecutive message dispatches to prevent outbound activity from triggering algorithmic blast detections.
              </p>
            </div>

            {/* Feature 3 */}
            <div className="capability-editorial-card">
              <div className="cap-icon-box">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" /></svg>
              </div>
              <h3 className="cap-title">Automated 4-Stage Warmup</h3>
              <p className="cap-desc">
                Ramps new mailboxes gradually across four distinct phases&mdash;from initial warming to steady volume&mdash;calibrated against domain age and plan caps.
              </p>
            </div>

            {/* Feature 4 */}
            <div className="capability-editorial-card">
              <div className="cap-icon-box">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>
              </div>
              <h3 className="cap-title">Live SPF, DKIM &amp; DMARC Diagnostics</h3>
              <p className="cap-desc">
                Performs active DNS queries against your sending domain to verify authentication records before you launch, flagging alignment gaps early.
              </p>
            </div>

            {/* Feature 5 */}
            <div className="capability-editorial-card">
              <div className="cap-icon-box">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" /><polyline points="10 9 9 9 8 9" /></svg>
              </div>
              <h3 className="cap-title">Pre-Flight Content Intelligence</h3>
              <p className="cap-desc">
                Scans templates for trigger words, checks personalization merge variable coverage (e.g. &#123;&#123;name&#125;&#125;), and validates daily send limits before dispatch.
              </p>
            </div>

            {/* Feature 6 */}
            <div className="capability-editorial-card">
              <div className="cap-icon-box">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 11 12 14 22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /></svg>
              </div>
              <h3 className="cap-title">Automated Follow-ups &amp; Reply Stop</h3>
              <p className="cap-desc">
                Executes multi-touch sequences on custom schedules. Inbound replies immediately halt remaining sequence touches for that contact.
              </p>
            </div>
          </div>
        </section>

        {/* =========================================================================
            SECTION 6: PRICING
            ========================================================================= */}
        <section id="pricing" className="editorial-section" aria-labelledby="pricing-title">
          <div className="section-header-editorial">
            <span className="section-kicker">Transparent Pricing</span>
            <h2 id="pricing-title" className="section-title">
              Predictable Plans That Scale With You
            </h2>
            <p className="section-subtitle">
              Choose Lite for solo senders or Starter for multi-inbox scaling, automated warmup, and A/B testing.
            </p>
          </div>

          <div className="pricing-embed-container">
            <PricingCards nonce={nonce} />
          </div>
        </section>

        {/* =========================================================================
            SECTION 7: FAQ
            ========================================================================= */}
        <section id="faq" className="editorial-section" aria-labelledby="faq-title">
          <div className="section-header-editorial">
            <span className="section-kicker">Clarity &amp; Questions</span>
            <h2 id="faq-title" className="section-title">
              Frequently Asked Questions
            </h2>
            <p className="section-subtitle">
              Transparent, factual answers regarding deliverability, authentication, and platform architecture.
            </p>
          </div>

          <div className="faq-embed-container">
            <FaqAccordion />
          </div>
        </section>

        {/* =========================================================================
            SECTION 8: FINAL CTA
            ========================================================================= */}
        <section className="final-cta-editorial-section" aria-labelledby="final-cta-title">
          <div className="final-cta-card">
            <div className="final-cta-content">
              <span className="final-cta-pill">GET STARTED SAFELY</span>
              <h2 id="final-cta-title" className="final-cta-heading">
                Start running disciplined cold outreach today.
              </h2>
              <p className="final-cta-copy">
                Connect your Google Workspace mailbox in minutes. Configure your first campaign with pre-flight safety checks and randomized pacing.
              </p>
              <div className="final-cta-button-row">
                <Link href="/signup" className="final-cta-primary-btn">
                  Create Free Account →
                </Link>
                <Link href="/pricing" className="final-cta-secondary-btn">
                  View Plan Features
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>
    </>
  );
}
