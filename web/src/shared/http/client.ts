export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public requestId?: string, public fieldErrors?: Record<string, string>) { super(message); }
}
export interface PageResult<T> { items: T[]; total: number; page: number; pageSize: number }
let csrf: { token: string; headerName: string } | null = null;
let loadingCsrf: Promise<void> | null = null;
export function clearCsrf() { csrf = null; loadingCsrf = null; }
async function ensureCsrf() {
  if (csrf) return;
  if (!loadingCsrf) loadingCsrf = (async () => {
    const response = await fetch('/api/v1/auth/csrf', { credentials: 'same-origin', cache: 'no-store' });
    if (!response.ok) throw new Error('无法建立安全会话，请刷新重试');
    const body = await response.json();
    if (typeof body?.data?.token !== 'string' || !body.data.token || body.data.headerName !== 'X-CSRF-TOKEN') throw new Error('安全会话响应不完整，请刷新重试');
    csrf = body.data;
  })().finally(() => { loadingCsrf = null; });
  await loadingCsrf;
}
type Options = Omit<RequestInit, 'body'> & { body?: unknown };
export async function api<T>(path: string, options: Options = {}): Promise<T> {
  const headers = new Headers(options.headers);
  const method = options.method ?? 'GET';
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) { await ensureCsrf(); if (csrf) headers.set(csrf.headerName, csrf.token); }
  let body: BodyInit | undefined;
  if (options.body instanceof FormData || options.body instanceof URLSearchParams) body = options.body;
  else if (options.body !== undefined) { headers.set('Content-Type', 'application/json'); body = JSON.stringify(options.body); }
  const response = await fetch(`/api/v1${path}`, { ...options, method, body, headers, credentials: 'same-origin', cache: 'no-store' });
  const decoded = await response.json().catch(() => null);
  const payload = decoded && typeof decoded === 'object' ? decoded : { message: '服务响应格式异常' };
  if (options.signal?.aborted) throw new DOMException('请求已取消', 'AbortError');
  if (!response.ok) {
    if (response.status === 401) { clearCsrf(); window.dispatchEvent(new Event('auth:expired')); }
    if (response.status === 403) clearCsrf();
    throw new ApiError(response.status, payload.code ?? 'REQUEST_FAILED', payload.message ?? '请求失败', payload.requestId, payload.fieldErrors);
  }
  if (!Object.hasOwn(payload, 'data')) throw new ApiError(502, 'INVALID_RESPONSE', '服务响应不完整，请稍后重试');
  return payload.data as T;
}
export function errorText(error: unknown): string {
  if (error instanceof ApiError) return `${error.message}${error.requestId ? `（请求编号 ${error.requestId}）` : ''}`;
  return error instanceof Error ? error.message : '操作失败，请重试';
}
