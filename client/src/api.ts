export class ApiError extends Error {
  code: string;
  field?: string;
  constructor(message: string, code: string, field?: string) {
    super(message);
    this.code = code;
    this.field = field;
  }
}

/** `offline` means no answer arrived. It never means "signed out". */
export async function api<T>(method: string, path: string, body?: unknown, waitMs = 90_000): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method, credentials: 'same-origin', signal: AbortSignal.timeout(waitMs),
      headers: { 'x-sahispend': '1', ...(body !== undefined && { 'content-type': 'application/json' }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError('Can’t reach the server. Check your connection and try again.', 'offline');
  }
  const data = await res.json().catch(() => null);
  // A sleeping host answers with its own page, not with our data.
  if (!data) throw new ApiError('The server isn’t ready yet. Try again in a minute.', 'waking');
  if (!res.ok) throw new ApiError(data.error ?? 'Something went wrong.', data.code ?? 'server', data.field);
  return data as T;
}
