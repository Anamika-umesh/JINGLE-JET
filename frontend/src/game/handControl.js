export function getHandLane(x) {
  if (x < 0.38) return 0;
  if (x > 0.62) return 2;
  return 1;
}

export function getApiBaseUrl() {
  const configuredUrl = import.meta.env.VITE_API_BASE_URL?.trim();

  if (!configuredUrl) {
    if (import.meta.env.PROD) {
      throw new Error("Set VITE_API_BASE_URL to your deployed backend URL.");
    }
    return "http://127.0.0.1:5000";
  }

  const apiUrl = new URL(configuredUrl);
  if (apiUrl.protocol !== "https:" && apiUrl.protocol !== "http:") {
    throw new Error("VITE_API_BASE_URL must use HTTP or HTTPS.");
  }
  if (import.meta.env.PROD && apiUrl.protocol !== "https:") {
    throw new Error("The deployed backend URL must use HTTPS.");
  }

  return apiUrl.toString().replace(/\/+$/, "");
}

export async function sendHandFrame(apiBaseUrl, sessionId, frame, fetchImpl = fetch) {
  const response = await fetchImpl(`${apiBaseUrl}/hand-position`, {
    method: "POST",
    headers: {
      "Content-Type": "image/jpeg",
      "X-Session-ID": sessionId,
    },
    body: frame,
  });
  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || "Hand tracking request failed");
  }
  if (data.session_id !== sessionId) {
    throw new Error("Hand tracking response did not match this player session");
  }

  return data;
}
