import { getClientFingerprint } from "@/lib/client-fingerprint";

type ApiClientOptions = Omit<RequestInit, "body"> & {
  body?: unknown;
  timeoutMs?: number;
  retries?: number;
};

export class ApiError extends Error {
  public status: number;
  public code?: string | undefined;
  public redirectTo?: string | undefined;

  constructor(status: number, message: string, code?: string, redirectTo?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.redirectTo = redirectTo;
    this.name = "ApiError";
  }
}

async function fetchWithRetry(url: string, options: RequestInit, retries: number): Promise<Response> {
  let attempt = 0;
  while (attempt <= retries) {
    try {
      const response = await fetch(url, options);
      
      // Retry on 429 Too Many Requests or 500+ Server Errors
      if (!response.ok && (response.status === 429 || response.status >= 500) && attempt < retries) {
        attempt++;
        const backoff = Math.min(1000 * Math.pow(2, attempt), 5000);
        const retryAfter = response.headers.get("Retry-After");
        const delayMs = retryAfter && !isNaN(parseInt(retryAfter, 10)) ? parseInt(retryAfter, 10) * 1000 : backoff;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
      
      return response;
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw error; // Don't retry aborts
      }
      if (attempt < retries) {
        attempt++;
        const backoff = Math.min(1000 * Math.pow(2, attempt), 5000);
        await new Promise((resolve) => setTimeout(resolve, backoff));
        continue;
      }
      throw error;
    }
  }
  throw new Error("Unreachable");
}

export async function apiClient<T = any>(url: string, options: ApiClientOptions = {}): Promise<T> {
  const { timeoutMs = 15000, retries = 2, body, headers, ...rest } = options;

  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);

  const requestHeaders = new Headers(headers);
  
  if (typeof window !== "undefined") {
    requestHeaders.set("x-pacereach-fingerprint", getClientFingerprint());
  }

  if (body && !requestHeaders.has("Content-Type")) {
    requestHeaders.set("Content-Type", "application/json");
  }

  try {
    const init: RequestInit = {
      ...rest,
      headers: requestHeaders,
      signal: controller.signal
    };
    if (body) {
      init.body = typeof body === "string" ? body : JSON.stringify(body);
    }

    const response = await fetchWithRetry(
      url,
      init,
      retries
    );

    clearTimeout(id);

    const responseText = await response.text();

    if (!response.ok) {
      let errorData: any = null;
      if (responseText) {
        try {
          errorData = JSON.parse(responseText);
        } catch {
          errorData = null;
        }
      }
      const nestedError =
        errorData && typeof errorData === "object" && "error" in errorData
          ? (errorData.error as Record<string, unknown>)
          : null;
      const plainTextError = responseText && responseText.trim().length > 0 ? responseText.trim() : null;
      throw new ApiError(
        response.status,
        (typeof nestedError?.message === "string" ? nestedError.message : null) ||
          errorData?.message ||
          errorData?.error ||
          plainTextError ||
          `Request failed with status ${response.status}`,
        (typeof nestedError?.code === "string" ? nestedError.code : undefined) || errorData?.code,
        errorData?.redirectTo
      );
    }

    const contentType = response.headers.get("content-type");
    if (contentType && contentType.includes("application/json")) {
      const json = responseText ? JSON.parse(responseText) : null;
      if (json && typeof json === "object" && ("success" in json || "ok" in json) && "data" in json) {
        return json.data as T;
      }
      return json as T;
    }

    return (responseText as unknown) as T;

  } catch (error) {
    clearTimeout(id);
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("Request timed out. Please check your connection and try again.");
    }
    throw error;
  }
}
