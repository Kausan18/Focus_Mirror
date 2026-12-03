type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

type ApiRequestOptions = {
  method?: HttpMethod;
  body?: unknown;
  jwt?: string | null;
  signal?: AbortSignal;
};

export class ApiError extends Error {
  readonly status: number;
  readonly data: unknown;
  readonly isNetworkError: boolean;

  constructor(
    status: number,
    message: string,
    data: unknown,
    isNetworkError = false,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
    this.isNetworkError = isNetworkError;
  }
}

export function resolveApiBaseUrl(): string {
  return process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "") ?? "";
}

function buildUrl(path: string): string {
  const baseUrl = resolveApiBaseUrl();
  return `${baseUrl}${path}`;
}

function getErrorMessage(status: number): string {
  if (status === 401) {
    return "Invalid credentials. Please check your details and try again.";
  }

  if (status === 403) {
    return "You do not have permission to perform this action.";
  }

  if (status === 409) {
    return "An account with this email already exists.";
  }

  if (status === 422) {
    return "The server rejected the submitted fields. Please verify your input.";
  }

  if (status >= 500) {
    return "Server error. Please try again in a moment.";
  }

  return "Request failed. Please try again.";
}

export async function apiRequest<TResponse>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<TResponse> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (options.jwt) {
    headers.Authorization = `Bearer ${options.jwt}`;
  }

  let response: Response;
  try {
    response = await fetch(buildUrl(path), {
      method: options.method ?? "GET",
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }

    const baseUrl = resolveApiBaseUrl();
    const targetLabel = baseUrl ? ` (${baseUrl})` : "";
    throw new ApiError(
      0,
      `Backend service is currently unreachable${targetLabel}. Verify that the FocusMirror API server is running and try again.`,
      null,
      true,
    );
  }

  const text = await response.text();
  const parsed = text ? safeJsonParse(text) : null;

  if (!response.ok) {
    throw new ApiError(response.status, getErrorMessage(response.status), parsed);
  }

  return parsed as TResponse;
}

function safeJsonParse(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}
