import type { Analytics, Club, Shot, ShotPage, User } from '../../shared/contracts';

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export async function api<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api${url}`, {
    ...options,
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-SwingSight-Request': '1',
      ...options.headers,
    },
  });
  const body = (await response.json()) as T & { error?: string };
  if (!response.ok) {
    throw new ApiError(body.error ?? 'The request could not be completed.', response.status);
  }
  return body;
}
export const getMe = () => api<{ user: User }>('/auth/me');
export const getClubs = () => api<{ clubs: Club[] }>('/clubs');
export const getShot = (id: string) => api<{ shot: Shot }>(`/shots/${id}`);
export const getShots = (query = '') => api<ShotPage>(`/shots${query}`);
export const getAnalytics = () => api<Analytics>('/analytics');
export function messageOf(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return 'Something went wrong. Please try again.';
}
