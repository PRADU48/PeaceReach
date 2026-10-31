export const REQUEST_ID_HEADER = "x-request-id";
export const TRACE_ID_HEADER = "x-trace-id";
export const CORRELATION_ID_HEADER = "x-correlation-id";

function createRequestId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function normalizeHeaderValue(value: string | null) {
  return value?.trim() || null;
}

export function getRequestId(request: Request) {
  return normalizeHeaderValue(request.headers.get(REQUEST_ID_HEADER)) || createRequestId();
}

export function getTraceId(request: Request) {
  return normalizeHeaderValue(request.headers.get(TRACE_ID_HEADER)) || getRequestId(request);
}

export function getCorrelationId(request: Request) {
  return normalizeHeaderValue(request.headers.get(CORRELATION_ID_HEADER)) || getTraceId(request);
}

export function getRequestContext(request: Request) {
  return {
    requestId: getRequestId(request),
    traceId: getTraceId(request),
    correlationId: getCorrelationId(request)
  };
}

export function applyRequestContextHeaders(headers: Headers, request: Request) {
  const context = getRequestContext(request);
  headers.set(REQUEST_ID_HEADER, context.requestId);
  headers.set(TRACE_ID_HEADER, context.traceId);
  headers.set(CORRELATION_ID_HEADER, context.correlationId);
  return context;
}
