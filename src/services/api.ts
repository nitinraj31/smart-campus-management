import { auth } from '../lib/firebase.ts';

let memoryDemoToken: string | null = null;

export function setDemoToken(token: string | null) {
  memoryDemoToken = token;
}

export function getDemoToken(): string | null {
  return memoryDemoToken;
}

export async function getAuthBearerToken(): Promise<string | null> {
  if (memoryDemoToken) return memoryDemoToken;
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) return null;
  return user.getIdToken();
}

export async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const token = await getAuthBearerToken();
  const headers = new Headers(init.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`);
  }
  return data as T;
}

export {
  exportTimetableCsv,
  exportTimetableExcel,
  exportTimetablePdf,
} from './exportService.ts';
export type {
  ExportGridEntry as GridExportEntry,
  ExportGridSlot as GridExportSlot,
} from '../domain/exportBuilders.ts';
