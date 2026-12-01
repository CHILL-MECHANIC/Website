// Calls /api/admin/booking?action=... with the signed-in admin's token. Throws the server's message.

export type RatePart = {
  id: string; name: string; category: string; section: string | null; unit: string | null;
  price: number | null; priceType: string; needsReview: boolean; isActive: boolean;
};

export class ApiError extends Error {
  constructor(message: string, public code?: string) { super(message); }
}

export async function adminApi<T>(action: string, init?: { query?: Record<string, string>; body?: unknown }): Promise<T> {
  const qs = new URLSearchParams({ action, ...init?.query }).toString();
  const res = await fetch(`/api/admin/booking?${qs}`, {
    method: init?.body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('auth_token') || ''}` },
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  // Locally Vite proxies /api to the Express backend; if that's down the reply isn't JSON.
  if (!res.headers.get('content-type')?.includes('json')) throw new ApiError(`The admin API isn't reachable (HTTP ${res.status}). Locally, start the backend: cd backend && npm run dev`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) throw new ApiError(data.message || `Request failed (${res.status})`, data.code);
  return data as T;
}

// The rate card is ~500 rows: load it once per page visit, filter in the browser.
let catalog: Promise<RatePart[]> | null = null;
export const loadCatalog = (fresh = false) => {
  if (fresh || !catalog) {
    catalog = adminApi<{ parts: RatePart[] }>('parts-catalog').then(d => d.parts);
    catalog.catch(() => { catalog = null; });
  }
  return catalog;
};
