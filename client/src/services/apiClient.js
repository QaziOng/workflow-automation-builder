export const API_BASE_URL = (
  import.meta.env?.VITE_API_BASE_URL || "http://localhost:5000/api"
).replace(/\/+$/, "");

export class ApiError extends Error {
  constructor(message, { status, code, details } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function apiRequest(path, options = {}) {
  const { body, headers: requestHeaders, ...fetchOptions } = options;
  const headers = new Headers(requestHeaders);

  if (body !== undefined) {
    headers.set("Content-Type", "application/json");
  }

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...fetchOptions,
      credentials: "include",
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(
      "Unable to reach the API. Check that the backend is running and the API URL is correct.",
    );
  }

  if (response.status === 204) {
    return null;
  }

  const contentType = response.headers.get("content-type") || "";
  let responseBody = null;

  if (contentType.includes("application/json")) {
    try {
      responseBody = await response.json();
    } catch {
      throw new ApiError("The API returned an invalid JSON response.", {
        status: response.status,
      });
    }
  }

  if (!response.ok) {
    const apiError = responseBody?.error;
    if (
      response.status === 401 &&
      ["UNAUTHENTICATED", "INVALID_TOKEN"].includes(apiError?.code) &&
      typeof window !== "undefined"
    ) {
      window.dispatchEvent(new Event("auth:unauthorized"));
    }

    throw new ApiError(
      apiError?.message || `Request failed with status ${response.status}.`,
      {
        status: response.status,
        code: apiError?.code,
        details: apiError?.details,
      },
    );
  }

  return responseBody?.data ?? responseBody;
}
