// SMTP Storage: Database operations for email accounts

import {
  deleteSmtpAccountForUser as deleteSmtpAccountForUserWithFallback,
  getSmtpAccountByUserId as getSmtpAccountByUserIdWithFallback,
  listSmtpAccountsByUserId as listSmtpAccountsByUserIdWithFallback,
  upsertSmtpAccount as upsertSmtpAccountWithFallback
} from "@/lib/local-store";

export type SmtpAccountRecord = {
  id?: string | undefined;
  userId: string;
  host: string;
  port: number;
  username: string;
  encryptedPassword: string;
  fromEmail: string;
  secure: boolean;
  createdAt?: Date | string | undefined;
  updatedAt?: Date | string | undefined;
};

export type SmtpAccountInput = {
  host: string;
  port: number;
  username: string;
  encryptedPassword: string;
  fromEmail: string;
  secure: boolean;
};



export async function getSmtpAccountByUserId(userId: string) {
  return getSmtpAccountByUserIdWithFallback(userId);
}

export async function listSmtpAccountsByUserId(userId: string) {
  return listSmtpAccountsByUserIdWithFallback(userId);
}

export async function getSmtpAccountsByUserIds(userIds: string[]) {
  if (userIds.length === 0) return [];

  const groupedRecords = await Promise.all(userIds.map((userId) => listSmtpAccountsByUserIdWithFallback(userId)));
  return groupedRecords.flat();
}

export async function upsertSmtpAccount(userId: string, input: SmtpAccountInput) {
  await upsertSmtpAccountWithFallback(userId, {
    userId,
    ...input
  });
}

export async function saveSmtpAccount(userId: string, input: SmtpAccountInput & { id?: string }) {
  await upsertSmtpAccountWithFallback(userId, {
    userId,
    ...input
  });
}

export async function deleteSmtpAccountForUser(userId: string, smtpAccountId: string) {
  return deleteSmtpAccountForUserWithFallback(userId, smtpAccountId);
}

function hashInboxKey(value: string) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash;
}

export function pickSmtpAccountForJob(
  accounts: SmtpAccountRecord[],
  campaignId: string,
  recipientId: string
) {
  if (accounts.length === 0) {
    return null;
  }

  if (accounts.length === 1) {
    return accounts[0];
  }

  const index = hashInboxKey(`${campaignId}:${recipientId}`) % accounts.length;
  return accounts[index];
}
