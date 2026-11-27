"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { OUTFLO_PLAYBOOKS, SAMPLE_RECIPIENTS_CSV } from "@/lib/outreach-playbooks";
import { getClientFingerprint } from "@/lib/client-fingerprint";
import { FormError, FormSuccess } from "@/components/form-error";

type Template = {
  id: string;
  name: string;
  subject: string;
  message: string;
};

type FollowUpInput = {
  delayDays: number;
  subject: string;
  message: string;
};

type SafetyData = {
  score: number;
  warnings: string[];
};

type SafetyLimits = {
  plan: string;
  daily: number;
  monthly: number;
  recipientsPerCampaign: number;
};

type CampaignSafetyResponse = {
  safety?: SafetyData;
  recipientCount?: number;
  invalidRows?: number;
  duplicateRows?: number;
  limits?: SafetyLimits;
};

type ExperimentOption = {
  id: string;
  name: string;
  hypothesis: string;
  subjectA: string;
  subjectB: string;
  bodyA: string;
  bodyB: string;
  status: "draft" | "running";
};

type CampaignFormProps = {
  quickStart?: boolean | undefined;
  maxFollowUps?: number | undefined;
  abTestingEnabled?: boolean | undefined;
  experiments?: ExperimentOption[] | undefined;
};

const steps = [
  { id: 1, label: "Template & Copy" },
  { id: 2, label: "Audience & Leads" },
  { id: 3, label: "Timing & Cadence" },
  { id: 4, label: "Pre-Flight & Launch" }
];

function parseApiErrorMessage(data: unknown, fallback: string, thrownError?: unknown) {
  let message = fallback;
  let requestId: string | null = null;

  if (data && typeof data === "object") {
    const payload = data as Record<string, unknown>;
    const payloadError = payload.error;

    if (payloadError && typeof payloadError === "object") {
      const errorObject = payloadError as Record<string, unknown>;
      if (typeof errorObject.message === "string" && errorObject.message.trim()) {
        message = errorObject.message;
      }
      if (typeof errorObject.requestId === "string" && errorObject.requestId.trim()) {
        requestId = errorObject.requestId;
      }
    } else if (typeof payloadError === "string" && payloadError.trim()) {
      message = payloadError;
    }

    if (message === fallback && typeof payload.message === "string" && payload.message.trim()) {
      message = payload.message;
    }

    if (!requestId && typeof payload.requestId === "string" && payload.requestId.trim()) {
      requestId = payload.requestId;
    }
  }

  if (message === fallback && thrownError instanceof Error && thrownError.message.trim()) {
    message = thrownError.message;
  }

  return requestId ? `${message} (Request ID: ${requestId})` : message;
}

export function CampaignForm({
  maxFollowUps = 2,
  abTestingEnabled = false,
  experiments = []
}: CampaignFormProps) {
  const router = useRouter();
  const [templates, setTemplates] = useState<Template[]>([]);

  const [activeStep, setActiveStep] = useState(1);
  const [name, setName] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [recipientsRaw, setRecipientsRaw] = useState("");
  const [mode, setMode] = useState<"now" | "later">("now");
  const [scheduledAt, setScheduledAt] = useState("");
  const [followUps, setFollowUps] = useState<FollowUpInput[]>([]);
  const [selectedPlaybookId, setSelectedPlaybookId] = useState(OUTFLO_PLAYBOOKS[0]?.id || "");
  const [useAbTest, setUseAbTest] = useState(false);
  const [selectedExperimentId, setSelectedExperimentId] = useState("");
  const [abName, setAbName] = useState("");
  const [abHypothesis, setAbHypothesis] = useState("");
  const [subjectA, setSubjectA] = useState("");
  const [subjectB, setSubjectB] = useState("");
  const [bodyA, setBodyA] = useState("");
  const [bodyB, setBodyB] = useState("");

  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [safety, setSafety] = useState<SafetyData | null>(null);
  const [recipientCount, setRecipientCount] = useState<number | null>(null);
  const [invalidRows, setInvalidRows] = useState(0);
  const [duplicateRows, setDuplicateRows] = useState(0);
  const [needsSafetyAcknowledge, setNeedsSafetyAcknowledge] = useState(false);
  const [safetyLimits, setSafetyLimits] = useState<SafetyLimits | null>(null);

  const canAddFollowUp = useMemo(() => followUps.length < maxFollowUps, [followUps.length, maxFollowUps]);

  useEffect(() => {
    async function loadTemplates() {
      const response = await fetch("/api/templates", { cache: "no-store" });
      if (!response.ok) {
        return;
      }
      const payload = await response.json();
      setTemplates(payload.templates || []);
    }

    loadTemplates();
  }, []);

  function applyPlaybook(playbookId: string) {
    const selected = OUTFLO_PLAYBOOKS.find((playbook) => playbook.id === playbookId);
    if (!selected) {
      return;
    }

    setSelectedPlaybookId(playbookId);
    if (!name.trim()) {
      setName(`${selected.name} Campaign`);
    }
    setSubject(selected.subject);
    setMessage(selected.message);
    if (useAbTest) {
      setSubjectA(selected.subject);
      setBodyA(selected.message);
    }
    setFollowUps(selected.followUps);
    setNeedsSafetyAcknowledge(false);
  }

  function applyExperiment(experimentId: string) {
    const selected = experiments.find((experiment) => experiment.id === experimentId);
    if (!selected) {
      return;
    }

    setSelectedExperimentId(experimentId);
    setUseAbTest(true);
    setAbName(selected.name);
    setAbHypothesis(selected.hypothesis);
    setSubjectA(selected.subjectA);
    setSubjectB(selected.subjectB);
    setBodyA(selected.bodyA);
    setBodyB(selected.bodyB);
    setSubject(selected.subjectA);
    setMessage(selected.bodyA);
    setNeedsSafetyAcknowledge(false);
  }

  async function handleTemplateChange(templateId: string) {
    const selected = templates.find((template) => template.id === templateId);
    if (!selected) {
      return;
    }

    setSubject(selected.subject);
    setMessage(selected.message);
    if (useAbTest) {
      setSubjectA(selected.subject);
      setBodyA(selected.message);
    }
    setNeedsSafetyAcknowledge(false);
  }

  async function handleCsvUpload(file: File | null) {
    if (!file) {
      return;
    }

    const text = await file.text();
    setRecipientsRaw(text);
    setNeedsSafetyAcknowledge(false);
  }

  async function runSafetyCheck(): Promise<CampaignSafetyResponse | null> {
    setError(null);
    const resolvedSubject = (abTestingEnabled && useAbTest ? subjectA : subject).trim();
    const resolvedMessage = (abTestingEnabled && useAbTest ? bodyA : message).trim();
    const resolvedRecipients = recipientsRaw.trim();

    if (!resolvedSubject) {
      setError("Please provide a subject line before checking safety.");
      return null;
    }
    if (!resolvedMessage) {
      setError("Please provide message body text before checking safety.");
      return null;
    }
    if (!resolvedRecipients) {
      setError("Please provide at least one recipient email before checking safety.");
      return null;
    }

    const abTestPayload =
      abTestingEnabled && useAbTest
        ? {
            enabled: true,
            name: abName,
            hypothesis: abHypothesis,
            subjectA,
            subjectB,
            bodyA,
            bodyB
          }
        : undefined;

    try {
      const response = await fetch("/api/campaigns/check", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-pacereach-fingerprint": getClientFingerprint()
        },
        body: JSON.stringify({
          subject: abTestPayload?.subjectA || subject,
          message: abTestPayload?.bodyA || message,
          recipientsRaw,
          abTest: abTestPayload
        })
      });

      let payload: unknown = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }

      if (!response.ok) {
        setError(parseApiErrorMessage(payload, "Failed to run safety check"));
        return null;
      }

      const parsedPayload = (payload || {}) as CampaignSafetyResponse;
      setSafety(parsedPayload.safety || null);
      setRecipientCount(parsedPayload.recipientCount ?? 0);
      setInvalidRows(parsedPayload.invalidRows ?? 0);
      setDuplicateRows(parsedPayload.duplicateRows ?? 0);
      setSafetyLimits(parsedPayload.limits ?? null);
      return parsedPayload;
    } catch (thrownError) {
      setError(parseApiErrorMessage(null, "Network error during safety check", thrownError));
      return null;
    }
  }

  function resetSafetyAcknowledgement() {
    setNeedsSafetyAcknowledge(false);
    setSafety(null);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    setError(null);
    setStatus(null);

    if (!name.trim()) {
      setActiveStep(1);
      setError("Please enter a campaign name before launching.");
      return;
    }

    if (abTestingEnabled && useAbTest) {
      if (!abName.trim() || !subjectA.trim() || !subjectB.trim() || !bodyA.trim() || !bodyB.trim()) {
        setActiveStep(1);
        setError("Please complete all A/B test subject and body fields before launching.");
        return;
      }
    } else if (!subject.trim() || !message.trim()) {
      setActiveStep(1);
      setError("Please enter an email subject and message body before launching.");
      return;
    }

    if (!recipientsRaw.trim()) {
      setActiveStep(2);
      setError("Please add at least one recipient before launching.");
      return;
    }

    if (mode === "later" && !scheduledAt.trim()) {
      setActiveStep(3);
      setError("Please choose a scheduled date and time before launching.");
      return;
    }

    setLoading(true);

    const checked = await runSafetyCheck();
    if (!checked) {
      setLoading(false);
      return;
    }

    if (checked.safety && checked.safety.warnings.length > 0 && !needsSafetyAcknowledge) {
      setNeedsSafetyAcknowledge(true);
      setLoading(false);
      setStatus("Deliverability warnings detected. Review recommendations and click 'Launch Anyway' to proceed.");
      return;
    }

    const abTestPayload =
      abTestingEnabled && useAbTest
        ? {
            enabled: true,
            name: abName,
            hypothesis: abHypothesis,
            subjectA,
            subjectB,
            bodyA,
            bodyB
          }
        : undefined;

    try {
      const response = await fetch("/api/campaigns", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-pacereach-fingerprint": getClientFingerprint()
        },
        body: JSON.stringify({
          name,
          subject: abTestPayload?.subjectA || subject,
          message: abTestPayload?.bodyA || message,
          recipientsRaw,
          mode,
          scheduledAt: mode === "later" ? scheduledAt : undefined,
          followUps,
          abTest: abTestPayload
        })
      });

      let payload: unknown = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }

      if (!response.ok) {
        setLoading(false);
        setError(parseApiErrorMessage(payload, "Failed to create campaign"));
        return;
      }

      const parsedPayload = (payload || {}) as { campaignId?: string };
      setStatus("Campaign created successfully. Redirecting...");
      router.push(`/campaigns/${parsedPayload.campaignId || ""}`);
    } catch (thrownError) {
      setLoading(false);
      setError(parseApiErrorMessage(null, "Network error — please check your connection and try again.", thrownError));
    }
  }

  return (
    <form onSubmit={onSubmit} style={{ display: "grid", gap: "20px" }}>
      {/* Sleek Step Indicator Bar */}
      <nav aria-label="Campaign builder steps" className="stepper-row" style={{ marginBottom: 0 }}>
        {steps.map((step) => {
          const isActive = activeStep === step.id;
          const isCompleted = activeStep > step.id;
          return (
            <button
              key={step.id}
              type="button"
              className={`step-chip ${isActive ? "active" : isCompleted ? "completed" : ""}`}
              onClick={() => setActiveStep(step.id)}
            >
              <span>{isCompleted ? "✓" : `0${step.id}`}</span>
              <span>{step.label}</span>
            </button>
          );
        })}
      </nav>

      {/* STEP 1: Pick Playbook & Draft Copy */}
      {activeStep === 1 && (
        <section className="card" style={{ display: "grid", gap: "20px" }}>
          <div>
            <h2 style={{ fontSize: "1.2rem", fontWeight: 700, margin: "0 0 4px 0" }}>Step 1: Sequence Strategy &amp; Copy</h2>
            <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
              Select a battle-tested outbound playbook or draft your personalized subject line and message.
            </p>
          </div>

          <div>
            <label htmlFor="campaign-name">Campaign Name</label>
            <input
              id="campaign-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Q3 SaaS Founder Outbound"
              required
            />
          </div>

          {/* Playbooks Grid */}
          <div>
            <label style={{ marginBottom: 8 }}>Select Outbound Playbook</label>
            <div className="playbook-grid" style={{ marginTop: 0 }}>
              {OUTFLO_PLAYBOOKS.map((playbook) => {
                const isSelected = selectedPlaybookId === playbook.id;
                return (
                  <button
                    key={playbook.id}
                    type="button"
                    aria-pressed={isSelected}
                    className={`playbook-card ${isSelected ? "active" : ""}`}
                    onClick={() => applyPlaybook(playbook.id)}
                    style={{ textAlign: "left" }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span className="playbook-title">{playbook.name}</span>
                      {isSelected ? <span className="pill pill-burgundy" style={{ fontSize: "0.7rem" }}>Selected</span> : null}
                    </div>
                    <span className="playbook-subtitle">{playbook.audience}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {templates.length > 0 && (
            <div>
              <label htmlFor="saved-template">Or load saved template</label>
              <select id="saved-template" onChange={(e) => handleTemplateChange(e.target.value)} defaultValue="">
                <option value="">Choose a saved template…</option>
                {templates.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.name} ({tpl.subject})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* A/B Testing Notice / Controls */}
          {abTestingEnabled && (
            <div style={{ background: "var(--surface-secondary)", padding: "16px", borderRadius: "var(--radius)", border: "1px solid var(--border-subtle)" }}>
              <div className="link-row" style={{ justifyContent: "space-between" }}>
                <div>
                  <p style={{ fontWeight: 650, margin: 0, fontSize: "0.92rem" }}>A/B Split Variant Testing</p>
                  <p className="muted" style={{ margin: "2px 0 0 0", fontSize: "0.82rem" }}>Test two first-touch subject angles across your audience.</p>
                </div>
                <label className="link-row" style={{ gap: 6, fontSize: "0.85rem", cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={useAbTest}
                    onChange={(e) => {
                      const val = e.target.checked;
                      setUseAbTest(val);
                      if (val) {
                        setSubjectA((cur) => cur || subject);
                        setBodyA((cur) => cur || message);
                        setAbName((cur) => cur || `${name || "Campaign"} Variant Test`);
                        setAbHypothesis((cur) => cur || "Testing shorter vs longer value proposition.");
                      }
                      resetSafetyAcknowledgement();
                    }}
                  />
                  Enable Split Test
                </label>
              </div>

              {useAbTest && (
                <div className="form-grid" style={{ marginTop: 14 }}>
                  {experiments.length > 0 ? (
                    <div>
                      <label htmlFor="experiment">Load saved experiment</label>
                      <select id="experiment" value={selectedExperimentId} onChange={(e) => applyExperiment(e.target.value)}>
                        <option value="">Select saved experiment</option>
                        {experiments.map((exp) => (
                          <option key={exp.id} value={exp.id}>
                            {exp.name} ({exp.status})
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}

                  <div>
                    <label htmlFor="abName">Experiment name</label>
                    <input id="abName" value={abName} onChange={(e) => setAbName(e.target.value)} required={useAbTest} />
                  </div>
                  <div>
                    <label htmlFor="subjectA">Subject Variant A</label>
                    <input
                      id="subjectA"
                      value={subjectA}
                      onChange={(e) => {
                        setSubjectA(e.target.value);
                        setSubject(e.target.value);
                      }}
                      required={useAbTest}
                    />
                  </div>
                  <div>
                    <label htmlFor="subjectB">Subject Variant B</label>
                    <input id="subjectB" value={subjectB} onChange={(e) => setSubjectB(e.target.value)} required={useAbTest} />
                  </div>
                </div>
              )}
            </div>
          )}

          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 4 }}>
              <label htmlFor="subject" style={{ margin: 0 }}>Subject Line</label>
              <span className="muted" style={{ fontSize: "0.78rem" }}>Merge tags: <code>{"{{name}}"}</code>, <code>{"{{company}}"}</code></span>
            </div>
            <input
              id="subject"
              value={subject}
              onChange={(e) => {
                setSubject(e.target.value);
                if (useAbTest) setSubjectA(e.target.value);
                resetSafetyAcknowledgement();
              }}
              placeholder="quick question regarding {{company}}"
              required
            />
          </div>

          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 4 }}>
              <label htmlFor="message" style={{ margin: 0 }}>First-Touch Email Body</label>
              <span className="muted" style={{ fontSize: "0.78rem" }}>Plaintext human formatting is prioritized</span>
            </div>
            <textarea
              id="message"
              value={message}
              onChange={(e) => {
                setMessage(e.target.value);
                if (useAbTest) setBodyA(e.target.value);
                resetSafetyAcknowledgement();
              }}
              rows={6}
              placeholder={"Hi {{name}},\n\nNoticed {{company}} is scaling sales ops..."}
              required
            />
          </div>

          <div className="link-row" style={{ justifyContent: "space-between", paddingTop: 10, borderTop: "1px solid var(--border-subtle)" }}>
            <span className="muted" style={{ fontSize: "0.82rem" }}>Step 1 ready when subject and copy are filled.</span>
            <button type="button" className="primary-button" onClick={() => setActiveStep(2)}>
              Next: Add Recipients →
            </button>
          </div>
        </section>
      )}

      {/* STEP 2: Audience & Recipients */}
      {activeStep === 2 && (
        <section className="card" style={{ display: "grid", gap: "20px" }}>
          <div className="link-row" style={{ justifyContent: "space-between" }}>
            <div>
              <h2 style={{ fontSize: "1.2rem", fontWeight: 700, margin: "0 0 4px 0" }}>Step 2: Add Recipients</h2>
              <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
                CSV format: <code>email,name,company</code>. Invalid syntax and duplicate contacts are filtered automatically.
              </p>
            </div>
            <a href={SAMPLE_RECIPIENTS_CSV} download className="ghost-button" style={{ fontSize: "0.82rem" }}>
              Download Sample CSV
            </a>
          </div>

          <div className="form-grid">
            <div>
              <label htmlFor="csv-upload">Upload CSV Spreadsheet</label>
              <input
                id="csv-upload"
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => handleCsvUpload(e.target.files?.[0] || null)}
              />
            </div>

            <div>
              <label htmlFor="recipientsRaw">Or Paste Recipient List</label>
              <textarea
                id="recipientsRaw"
                value={recipientsRaw}
                onChange={(e) => {
                  setRecipientsRaw(e.target.value);
                  resetSafetyAcknowledgement();
                }}
                rows={6}
                placeholder={"alex@venturecorp.io, Alex, VentureCorp\nsarah@acme.com, Sarah, Acme Inc"}
                required
              />
              <p className="field-hint">One contact per row. PaceReach cleans whitespace and eliminates duplicate emails.</p>
            </div>
          </div>

          <div className="link-row" style={{ justifyContent: "space-between", paddingTop: 10, borderTop: "1px solid var(--border-subtle)" }}>
            <button type="button" className="ghost-button" onClick={() => setActiveStep(1)}>
              ← Back to Copy
            </button>
            <button type="button" className="primary-button" onClick={() => setActiveStep(3)}>
              Next: Timing &amp; Cadence →
            </button>
          </div>
        </section>
      )}

      {/* STEP 3: Timing & Automated Cadence */}
      {activeStep === 3 && (
        <section className="card" style={{ display: "grid", gap: "20px" }}>
          <div>
            <h2 style={{ fontSize: "1.2rem", fontWeight: 700, margin: "0 0 4px 0" }}>Step 3: Timing &amp; Follow-up Sequence</h2>
            <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
              Configure dispatch pacing and multi-step automated follow-ups that halt instantly upon reply.
            </p>
          </div>

          <div className="inline-grid">
            <div>
              <label htmlFor="send-mode">Dispatch Mode</label>
              <select
                id="send-mode"
                value={mode}
                onChange={(e) => {
                  setMode(e.target.value as "now" | "later");
                  resetSafetyAcknowledgement();
                }}
              >
                <option value="now">Send immediately with human pacing (60-120s)</option>
                <option value="later">Schedule for future date/time</option>
              </select>
            </div>

            {mode === "later" && (
              <div>
                <label htmlFor="scheduledAt">Scheduled Start Time</label>
                <input
                  id="scheduledAt"
                  type="datetime-local"
                  value={scheduledAt}
                  onChange={(e) => {
                    setScheduledAt(e.target.value);
                    resetSafetyAcknowledgement();
                  }}
                  required
                />
              </div>
            )}
          </div>

          {/* Follow-up Sequence */}
          <div style={{ background: "var(--surface-secondary)", padding: "18px", borderRadius: "var(--radius)", border: "1px solid var(--border-subtle)" }}>
            <div className="link-row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
              <div>
                <h3 style={{ fontSize: "1rem", fontWeight: 700, margin: 0 }}>Automated Follow-ups</h3>
                <p className="muted" style={{ margin: 0, fontSize: "0.82rem" }}>
                  Dispatched only if prospect has not replied (Max {maxFollowUps}).
                </p>
              </div>
              <button
                type="button"
                className="ghost-button"
                style={{ fontSize: "0.82rem", padding: "5px 12px" }}
                disabled={!canAddFollowUp}
                onClick={() => {
                  setFollowUps((cur) => [
                    ...cur,
                    {
                      delayDays: cur.length === 0 ? 3 : 5,
                      subject: cur.length === 0 ? "Quick follow-up" : "Final thoughts",
                      message: "Hi {{name}},\n\nFollowing up on my note below in case this got buried.\n\nBest,\nYour Name"
                    }
                  ]);
                  resetSafetyAcknowledgement();
                }}
              >
                + Add Follow-up Step
              </button>
            </div>

            {followUps.length === 0 && (
              <p className="muted" style={{ fontSize: "0.86rem", fontStyle: "italic", margin: 0 }}>
                No follow-ups added yet. Single-touch campaign will be sent.
              </p>
            )}

            {followUps.map((followUp, index) => (
              <div
                key={index}
                style={{
                  background: "var(--surface)",
                  border: "1px solid var(--border)",
                  borderRadius: "var(--radius)",
                  padding: "14px",
                  marginTop: 10,
                  display: "grid",
                  gap: "10px"
                }}
              >
                <div className="link-row" style={{ justifyContent: "space-between" }}>
                  <span className="pill pill-burgundy" style={{ fontSize: "0.74rem" }}>
                    Follow-up #{index + 1}
                  </span>
                  <button
                    type="button"
                    className="ghost-button"
                    style={{ fontSize: "0.76rem", padding: "3px 8px", color: "var(--error)" }}
                    onClick={() => {
                      setFollowUps((cur) => cur.filter((_, i) => i !== index));
                      resetSafetyAcknowledgement();
                    }}
                  >
                    Remove
                  </button>
                </div>

                <div className="inline-grid">
                  <div>
                    <label style={{ fontSize: "0.8rem" }}>Delay after previous email</label>
                    <select
                      value={followUp.delayDays}
                      onChange={(e) => {
                        const next = [...followUps];
                        next[index] = { ...next[index]!, delayDays: Number(e.target.value) };
                        setFollowUps(next);
                        resetSafetyAcknowledgement();
                      }}
                    >
                      <option value={2}>Wait 2 days</option>
                      <option value={3}>Wait 3 days</option>
                      <option value={4}>Wait 4 days</option>
                      <option value={5}>Wait 5 days</option>
                      <option value={7}>Wait 7 days</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ fontSize: "0.8rem" }}>Follow-up Subject</label>
                    <input
                      value={followUp.subject}
                      onChange={(e) => {
                        const next = [...followUps];
                        next[index] = { ...next[index]!, subject: e.target.value };
                        setFollowUps(next);
                        resetSafetyAcknowledgement();
                      }}
                      required
                    />
                  </div>
                </div>

                <div>
                  <label style={{ fontSize: "0.8rem" }}>Message Body</label>
                  <textarea
                    value={followUp.message}
                    onChange={(e) => {
                      const next = [...followUps];
                      next[index] = { ...next[index]!, message: e.target.value };
                      setFollowUps(next);
                      resetSafetyAcknowledgement();
                    }}
                    rows={3}
                    required
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="link-row" style={{ justifyContent: "space-between", paddingTop: 10, borderTop: "1px solid var(--border-subtle)" }}>
            <button type="button" className="ghost-button" onClick={() => setActiveStep(2)}>
              ← Back to Audience
            </button>
            <button type="button" className="primary-button" onClick={() => setActiveStep(4)}>
              Next: Safety &amp; Launch →
            </button>
          </div>
        </section>
      )}

      {/* STEP 4: Safety Check & Launch */}
      {activeStep === 4 && (
        <section className="card" style={{ display: "grid", gap: "20px" }}>
          <div>
            <h2 style={{ fontSize: "1.2rem", fontWeight: 700, margin: "0 0 4px 0" }}>Step 4: Pre-Flight Safety &amp; Launch</h2>
            <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>
              Run automated spam word analysis, recipient validation, and check quota alignment before dispatch.
            </p>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(200px, 100%), 1fr))",
              gap: 12,
              padding: 16,
              background: "var(--surface-secondary)",
              borderRadius: "var(--radius)",
              border: "1px solid var(--border-subtle)"
            }}
          >
            <div>
              <span className="muted" style={{ fontSize: "0.78rem", textTransform: "uppercase", letterSpacing: "0.04em", display: "block" }}>Campaign Name</span>
              <strong style={{ fontSize: "0.95rem" }}>{name || "Untitled Campaign"}</strong>
            </div>
            <div>
              <span className="muted" style={{ fontSize: "0.78rem", textTransform: "uppercase", letterSpacing: "0.04em", display: "block" }}>Dispatch Mode</span>
              <strong style={{ fontSize: "0.95rem" }}>{mode === "now" ? "Immediate with pacing" : "Scheduled"}</strong>
            </div>
            <div>
              <span className="muted" style={{ fontSize: "0.78rem", textTransform: "uppercase", letterSpacing: "0.04em", display: "block" }}>Follow-up Cadence</span>
              <strong style={{ fontSize: "0.95rem" }}>{followUps.length} automated steps</strong>
            </div>
            <div>
              <span className="muted" style={{ fontSize: "0.78rem", textTransform: "uppercase", letterSpacing: "0.04em", display: "block" }}>Parsed Recipients</span>
              <strong style={{ fontSize: "0.95rem" }}>{recipientCount ?? "Check required"}</strong>
            </div>
          </div>

          <div>
            <button type="button" className="ghost-button" onClick={runSafetyCheck}>
              Run Pre-Flight Spam Scanner
            </button>
          </div>

          {safety && (
            <div className={safety.warnings.length > 0 ? "warning" : "success"}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                <strong>Deliverability Safety Score: {safety.score} / 100</strong>
                <span className="pill" style={{ fontSize: "0.74rem" }}>Recipients: {recipientCount ?? 0}</span>
              </div>
              {safetyLimits && (
                <p style={{ margin: "4px 0", fontSize: "0.86rem" }}>
                  Plan {safetyLimits.plan}: {safetyLimits.daily} sends/day, {safetyLimits.monthly} sends/month.
                </p>
              )}
              {invalidRows > 0 && <p style={{ margin: "2px 0", fontSize: "0.84rem" }}>• Invalid email syntax rows flagged: {invalidRows}</p>}
              {duplicateRows > 0 && <p style={{ margin: "2px 0", fontSize: "0.84rem" }}>• Duplicate contacts filtered: {duplicateRows}</p>}
              {safety.warnings.length > 0 && (
                <div style={{ marginTop: 8 }}>
                  <p style={{ fontWeight: 650, margin: "0 0 4px 0", fontSize: "0.86rem" }}>Spam Filter Triggers Identified:</p>
                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                    {safety.warnings.map((w) => (
                      <li key={w} style={{ fontSize: "0.84rem" }}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          <div className="link-row" style={{ justifyContent: "space-between", paddingTop: 10, borderTop: "1px solid var(--border-subtle)" }}>
            <button type="button" className="ghost-button" onClick={() => setActiveStep(3)}>
              ← Back to Timing
            </button>

            <button type="submit" className="primary-button btn-lg" disabled={loading}>
              {loading
                ? "Launching Sequence…"
                : needsSafetyAcknowledge
                ? "Acknowledge Warnings & Launch"
                : "Create & Launch Campaign →"}
            </button>
          </div>
        </section>
      )}

      <FormError error={error} />
      <FormSuccess message={status} />
    </form>
  );
}
