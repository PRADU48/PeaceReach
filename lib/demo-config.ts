export function isDemoModeEnabled(): boolean {
  return process.env.DEMO_MODE === "true";
}

export function isDemoLocalAuthEnabled(): boolean {
  return isDemoModeEnabled() && process.env.DEMO_LOCAL_AUTH === "true";
}

export function isDemoEmailSendDisabled(): boolean {
  return isDemoModeEnabled() && process.env.DEMO_EMAIL_SEND_ENABLED !== "true";
}

export function isDemoScreenshotMode(): boolean {
  return isDemoModeEnabled() && process.env.DEMO_SCREENSHOT_MODE === "true";
}
