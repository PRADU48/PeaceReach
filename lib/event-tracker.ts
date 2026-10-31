
import { randomUUID } from "crypto";

export const trackEvent = async (eventType: string, userId?: string | null, metadata: Record<string, any> = {}) => {
  if (typeof window !== "undefined") {
    return; // Safety for client-side
  }

  try {
    const { dbClient } = await import("./drizzle-client");
    await dbClient.systemEvent.create({
      data: {
        id: randomUUID(),
        eventType,
        userId: userId ?? null,
        metadata: JSON.stringify(metadata),
        createdAt: new Date().toISOString()
      } as any
    });
    // Also log to console for visibility in logs
    console.log(JSON.stringify({ level: "event", eventType, userId, timestamp: new Date().toISOString(), ...metadata }));
  } catch (err) {
    console.error("Failed to track event:", err);
  }
};
