const SUSPICIOUS_PHRASES = [
  "free money",
  "risk free",
  "guaranteed",
  "act now",
  "click here",
  "limited time",
  "urgent",
  "winner"
];

type SafetyInput = {
  recipientCount: number;
  dailyLimit: number;
  monthlyLimit: number;
  delayEnabled: boolean;
  subject: string;
  message: string;
  sentToday?: number | undefined;
  sentMonth?: number | undefined;
};

// Spam Safety: Email content safety checks

export function getSpamSafety(input: SafetyInput) {
  const warnings: string[] = [];
  const sentToday = input.sentToday ?? 0;
  const sentMonth = input.sentMonth ?? 0;
  const projectedToday = sentToday + input.recipientCount;
  const projectedMonth = sentMonth + input.recipientCount;

  if (input.recipientCount === 0) {
    warnings.push("No valid recipients found. Upload a CSV or paste valid email rows.");
  }

  if (projectedToday > input.dailyLimit) {
    warnings.push(
      `This launch would send about ${projectedToday} emails today (${sentToday} already sent), above your daily limit of ${input.dailyLimit}.`
    );
  }

  if (!input.delayEnabled) {
    warnings.push("Random send delay is disabled. Keep 40-50s delays to avoid SMTP blocks.");
  }

  const combinedText = `${input.subject} ${input.message}`.toLowerCase();
  const hasNamePersonalization = /{{\s*name\s*}}/i.test(combinedText);
  const hasCompanyPersonalization = /{{\s*company\s*}}/i.test(combinedText);

  if (!hasNamePersonalization && !hasCompanyPersonalization) {
    warnings.push("Message is missing personalization variables. Add {{name}} or {{company}}.");
  } else if (!hasNamePersonalization || !hasCompanyPersonalization) {
    warnings.push("Personalization is partial. Using both {{name}} and {{company}} usually improves deliverability.");
  }

  const matched = SUSPICIOUS_PHRASES.filter((word) => combinedText.includes(word));
  if (matched.length > 0) {
    warnings.push(`Message includes risky terms: ${matched.join(", ")}.`);
  }

  if (projectedMonth > input.monthlyLimit) {
    warnings.push(
      `This launch would reach about ${projectedMonth} emails this month (${sentMonth} already sent), above your monthly limit of ${input.monthlyLimit}.`
    );
  }

  return {
    score: Math.max(0, 100 - warnings.length * 20),
    warnings
  };
}
