export type FollowUpDraft = {
  delayDays: number;
  subject: string;
  message: string;
};

export type OutreachPlaybook = {
  id: string;
  name: string;
  audience: string;
  subject: string;
  message: string;
  followUps: FollowUpDraft[];
};

export const SAMPLE_RECIPIENTS_CSV = "/sample-recipients.csv";

export const OUTFLO_PLAYBOOKS: OutreachPlaybook[] = [
  {
    id: "saas-outreach",
    name: "SaaS Outreach",
    audience: "B2B SaaS founders reaching teams with a clear pain point",
    subject: "Quick idea for {{company}}",
    message:
      "Hi {{name}},\n\nI noticed {{company}} is growing fast. We help teams improve outbound reply rates while protecting inbox placement.\n\nIf useful, I can share a 3-step setup that starts safely and scales without spam issues.\n\nOpen to a quick look?",
    followUps: [
      {
        delayDays: 2,
        subject: "Should I send the 3-step setup?",
        message:
          "Hi {{name}},\n\nFollowing up in case this got buried. I can send the exact setup we use to scale outreach safely.\n\nWorth sharing?"
      },
      {
        delayDays: 4,
        subject: "Last note",
        message:
          "Hi {{name}},\n\nLast follow-up from me. If timing is not right, no worries.\n\nIf you want, I can send a short deliverability checklist you can use anytime."
      }
    ]
  },
  {
    id: "agency-outreach",
    name: "Agency Outreach",
    audience: "Agencies pitching lead generation or outbound execution",
    subject: "Can we send more safely for {{company}}?",
    message:
      "Hi {{name}},\n\nWe help agencies send more emails safely while improving inbox placement and reply rates.\n\nIf you are testing outbound this month, I can share a clean campaign structure that avoids common spam triggers.\n\nInterested?",
    followUps: [
      {
        delayDays: 2,
        subject: "Worth a quick test?",
        message:
          "Hi {{name}},\n\nWanted to follow up. We can map a low-risk sending plan for {{company}} in one page.\n\nShould I send it over?"
      },
      {
        delayDays: 5,
        subject: "Closing the loop",
        message:
          "Hi {{name}},\n\nClosing this thread for now. If outbound becomes a focus, I am happy to share a safe scaling playbook."
      }
    ]
  },
  {
    id: "recruiter-outreach",
    name: "Recruiter Outreach",
    audience: "Recruiters sourcing candidates or hiring managers",
    subject: "Open to a short intro, {{name}}?",
    message:
      "Hi {{name}},\n\nI work with teams like {{company}} on targeted outreach that gets replies without high bounce risk.\n\nIf you are hiring this quarter, I can share a simple framework to improve response quality.\n\nOpen to it?",
    followUps: [
      {
        delayDays: 2,
        subject: "Quick bump",
        message:
          "Hi {{name}},\n\nBumping this in case it was missed. Happy to send the framework if useful."
      },
      {
        delayDays: 4,
        subject: "Should I close this?",
        message:
          "Hi {{name}},\n\nIf this is not relevant, I can close this out. If it helps, I can still send the one-page framework."
      }
    ]
  },
  {
    id: "local-business-outreach",
    name: "Local Business Outreach",
    audience: "Local service businesses and operators",
    subject: "Idea to bring more local leads to {{company}}",
    message:
      "Hi {{name}},\n\nI have a simple outreach strategy for local businesses that want more qualified conversations without sending risky volume.\n\nIf useful, I can share the exact message structure and sending limits.\n\nWant me to send it?",
    followUps: [
      {
        delayDays: 3,
        subject: "Still interested in the local strategy?",
        message:
          "Hi {{name}},\n\nFollowing up once. I can send a short version you can use immediately."
      },
      {
        delayDays: 5,
        subject: "Final follow-up",
        message:
          "Hi {{name}},\n\nFinal follow-up here. Happy to reconnect anytime if you want to scale outreach safely."
      }
    ]
  },
  {
    id: "lead-generation-outreach",
    name: "Lead Generation Outreach",
    audience: "Teams running outbound for pipeline generation",
    subject: "Need a safer outbound engine for {{company}}?",
    message:
      "Hi {{name}},\n\nIf you are building pipeline with cold email, the fastest wins usually come from better deliverability, not more volume.\n\nI can share a practical setup to improve inbox placement and replies in the first week.\n\nShould I send it?",
    followUps: [
      {
        delayDays: 2,
        subject: "Sharing the setup?",
        message:
          "Hi {{name}},\n\nCan share the exact warmup + pacing setup if you want to test quickly."
      },
      {
        delayDays: 4,
        subject: "Last ping",
        message:
          "Hi {{name}},\n\nLast ping from me. If outbound is a priority later, I am happy to help."
      }
    ]
  },
  {
    id: "follow-up-optimizer",
    name: "Follow-up Template",
    audience: "Teams improving follow-up sequences",
    subject: "Quick follow-up, {{name}}",
    message:
      "Hi {{name}},\n\nWanted to follow up on my previous note. If this is relevant for {{company}}, I can share details in one short message.\n\nWould that help?",
    followUps: [
      {
        delayDays: 2,
        subject: "Worth a quick look?",
        message:
          "Hi {{name}},\n\nChecking in once more. Happy to send a concise plan if helpful."
      },
      {
        delayDays: 4,
        subject: "Closing this out",
        message:
          "Hi {{name}},\n\nClosing this thread for now. Reach out anytime if you want to revisit."
      }
    ]
  }
];

export const PACEREACH_PLAYBOOKS = OUTFLO_PLAYBOOKS;
