"use client";

import { useState } from "react";

export type FaqItem = {
  question: string;
  answer: string;
};

const DEFAULT_FAQS: FaqItem[] = [
  {
    question: "How does PaceReach protect domain reputation?",
    answer:
      "PaceReach enforces randomized 40–50 second intervals between sends to emulate natural human behavior, restricts volume to calibrated daily caps, checks SPF, DKIM, and DMARC alignment via live DNS queries, and scans message copy for known spam keywords before dispatch."
  },
  {
    question: "Do I need SMTP credentials or app passwords?",
    answer:
      "No. PaceReach connects directly to your Google Workspace mailbox using official OAuth 2.0 with minimal send permissions (https://www.googleapis.com/auth/gmail.send). Your credentials are never stored as plaintext app passwords."
  },
  {
    question: "What is the difference between Lite and Starter?",
    answer:
      "Lite ($9/mo or $90/yr) supports 1 connected Google Workspace inbox, 50 daily emails, 1 active campaign, personalization, scheduling, and follow-ups. Starter ($19/mo or $190/yr) expands to 2 connected inboxes, 250 daily emails, unlimited campaigns, automated 4-stage mailbox warmup, inbox rotation, A/B testing, and spam-risk alerts."
  },
  {
    question: "How does automated reply detection work?",
    answer:
      "PaceReach checks for inbound prospect replies through the connected mailbox. When a recipient responds, the system halts all remaining follow-up steps for that contact, avoiding awkward or redundant messages."
  },
  {
    question: "Can I use multiple mailboxes to scale?",
    answer:
      "Yes. On the Starter plan, you can connect two Google Workspace mailboxes. When a campaign launches, PaceReach automatically rotates outbound volume between eligible mailboxes to stay safely below mailbox thresholds."
  },
  {
    question: "What safety checks run before a campaign starts?",
    answer:
      "Pre-flight safety analyzes recipient counts against your remaining daily and monthly caps, verifies that personalization variables (like {{name}} and {{company}}) are properly configured, and checks subject and body content against high-risk spam phrases."
  }
];

export function FaqAccordion({ items = DEFAULT_FAQS }: { items?: FaqItem[] }) {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  const toggle = (index: number) => {
    setOpenIndex((prev) => (prev === index ? null : index));
  };

  return (
    <div className="faq-accordion-container" role="region" aria-label="Frequently Asked Questions">
      {items.map((item, index) => {
        const isOpen = openIndex === index;
        const headingId = `faq-heading-${index}`;
        const panelId = `faq-panel-${index}`;

        return (
          <div
            key={item.question}
            className={`faq-accordion-item ${isOpen ? "is-open" : ""}`}
          >
            <h3>
              <button
                type="button"
                id={headingId}
                aria-expanded={isOpen}
                aria-controls={panelId}
                className="faq-accordion-trigger"
                onClick={() => toggle(index)}
              >
                <span className="faq-question-text">{item.question}</span>
                <span className="faq-icon-wrapper" aria-hidden="true">
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={`faq-chevron ${isOpen ? "rotate" : ""}`}
                  >
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </span>
              </button>
            </h3>
            <div
              id={panelId}
              role="region"
              aria-labelledby={headingId}
              className="faq-accordion-panel"
              hidden={!isOpen}
            >
              <div className="faq-answer-inner">
                <p>{item.answer}</p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
