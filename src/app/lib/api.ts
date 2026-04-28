/**
 * Thin wrapper around `fetch` that logs requests and responses at the
 * `debug` level in the browser console for diagnostic purposes.
 */
export async function apiFetch(url: string, init?: RequestInit): Promise<Response> {
  const method = init?.method ?? "GET";

  console.debug(`[api] → ${method} ${url}`, init?.body ? JSON.parse(init.body as string) : "");

  const response = await fetch(url, init);

  // Clone for logging so the original body stream stays unconsumed.
  // For SSE streams, log just the status (can't clone an SSE body cheaply).
  const isStream = response.headers.get("content-type")?.includes("text/event-stream");
  if (isStream) {
    console.debug(`[api] ← ${response.status} ${url} (SSE stream)`);
  } else {
    const clone = response.clone();
    const body = await clone.text().catch(() => "");
    console.debug(`[api] ← ${response.status} ${url}`, body ? tryParseJson(body) : "");
  }

  return response;
}

function tryParseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
