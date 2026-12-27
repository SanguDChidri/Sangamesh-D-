import type {
  BallEvent,
  ChatMessage,
  LeaderboardEntry,
  MatchSnapshot,
  PredictionBucket,
  PredictionRecord,
  User,
} from './types';

const TOKEN_KEY = 'krikbuzz_token';
const USER_KEY = 'krikbuzz_user';
const SNAPSHOT_CACHE_KEY = 'krikbuzz_last_snapshot_';

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getStoredUser(): User | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

export function saveAuth(token: string, user: User) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearAuth() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function cacheMatchSnapshot(match: MatchSnapshot) {
  try {
    localStorage.setItem(`${SNAPSHOT_CACHE_KEY}${match.id}`, JSON.stringify(match));
  } catch {
    // ignore quota errors
  }
}

export function getCachedMatchSnapshot(matchId: string): MatchSnapshot | null {
  try {
    const raw = localStorage.getItem(`${SNAPSHOT_CACHE_KEY}${matchId}`);
    return raw ? (JSON.parse(raw) as MatchSnapshot) : null;
  } catch {
    return null;
  }
}

export class ApiError extends Error {
  status: number;
  data: unknown;
  constructor(message: string, status: number, data?: unknown) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

const RAW_API_URL = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
const API_BASE = RAW_API_URL.includes('your-backend-name') ? '' : RAW_API_URL;

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text };
  }

  if (!res.ok) {
    const msg =
      data && typeof data === 'object' && 'error' in data
        ? String((data as { error: unknown }).error)
        : `Request failed (${res.status})`;
    throw new ApiError(msg, res.status, data);
  }

  return data as T;
}

export const api = {
  signup: (email: string, password: string, name: string) =>
    request<{ token: string; user: User }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, name }),
    }),
  login: (email: string, password: string) =>
    request<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  me: () => request<{ user: User }>('/api/auth/me'),
  getMatches: () => request<{ matches: MatchSnapshot[] }>('/api/matches'),
  getMatch: (id: string) => request<MatchSnapshot>(`/api/matches/${encodeURIComponent(id)}`),
  getBalls: (id: string, since = 0) =>
    request<{ balls: BallEvent[]; lastSeq: number }>(
      `/api/matches/${encodeURIComponent(id)}/balls?since=${since}`
    ),
  simulateBall: (id: string, outcome?: string) =>
    request<{ ball: BallEvent; match: MatchSnapshot }>(
      `/api/matches/${encodeURIComponent(id)}/simulate`,
      { method: 'POST', body: JSON.stringify(outcome ? { outcome } : {}) }
    ),
  submitPrediction: (id: string, innings: number, over: number, bucket: PredictionBucket) =>
    request<{ prediction: PredictionRecord }>(
      `/api/matches/${encodeURIComponent(id)}/predictions`,
      { method: 'POST', body: JSON.stringify({ innings, over, bucket }) }
    ),
  getMyPredictions: (id: string) =>
    request<{ predictions: PredictionRecord[] }>(
      `/api/matches/${encodeURIComponent(id)}/predictions/me`
    ),
  getLeaderboard: (id: string) =>
    request<{ leaderboard: LeaderboardEntry[] }>(
      `/api/matches/${encodeURIComponent(id)}/leaderboard`
    ),
  getChat: (id: string) =>
    request<{ messages: ChatMessage[] }>(`/api/matches/${encodeURIComponent(id)}/chat`),
  sendChat: (id: string, text: string) =>
    request<{ message: ChatMessage }>(`/api/matches/${encodeURIComponent(id)}/chat`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),
  askMatch: (id: string, question: string) =>
    request<{ answer: string; source: string }>(`/api/matches/${encodeURIComponent(id)}/ask`, {
      method: 'POST',
      body: JSON.stringify({ question }),
    }),
};
