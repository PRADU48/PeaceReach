# Gmail Reconnect Support Flow

## When to Use
Use when a user cannot connect Gmail, loses authorization, hits Google OAuth warnings, or cannot launch because no healthy Gmail inbox exists.

## Who Can Perform It
Support admin or owner.

## Required Access
PaceReach admin user lookup, Google OAuth dashboard for manual provider checks, user support email thread.

## Steps
1. Confirm the user is signed in and has an active paid entitlement.
2. Ask the user to reconnect from Inbox Settings.
3. Confirm the connected inbox appears as Gmail/Gmail API.
4. If launch is blocked, verify Gmail health and that the campaign has a connected Gmail inbox.
5. If OAuth fails, review Google OAuth consent status and allowed redirect URLs.

## Safety Warnings
- Do not ask users for Gmail passwords.
- Do not collect OAuth tokens in support messages.
- Ensure custom SMTP accounts are configured with valid credentials in Inbox Settings; for Google Workspace accounts, connect via Google OAuth rather than plain passwords.

## Verification
- Inbox Settings shows a connected Gmail account.
- Campaign launch passes the Gmail-required check.
- No raw OAuth or token details are exposed in logs or user messages.

## Rollback or Manual Recovery
- Remove the stale connected inbox record only after user confirmation.
- Ask the user to reconnect through Google OAuth.
- Pause campaigns until the user has a healthy Gmail inbox.
