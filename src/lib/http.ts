export function isAbortError(error: unknown) {
  return error instanceof Error && error.name === "AbortError";
}

export async function readApiJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as {
      error?: unknown;
    } | null;
    const message =
      payload && typeof payload.error === "string" && payload.error.trim()
        ? payload.error
        : `请求失败（${response.status}）`;
    throw new Error(message);
  }
  return (await response.json()) as T;
}
