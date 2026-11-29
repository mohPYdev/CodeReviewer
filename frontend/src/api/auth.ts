import { ApiError, apiRequest } from './client.ts';

export type User = {
  id: number;
  email: string;
  displayName: string;
  createdAt: string;
};

export type LoginInput = { email: string; password: string };
export type SignupInput = { email: string; displayName: string; password: string };

/** The signed-in user, or null when there is no valid session. */
export async function fetchCurrentUser(): Promise<User | null> {
  try {
    const { user } = await apiRequest<{ user: User }>('/auth/me');
    return user;
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return null;
    throw err;
  }
}

export async function login(input: LoginInput): Promise<User> {
  const { user } = await apiRequest<{ user: User }>('/auth/login', { method: 'POST', body: input });
  return user;
}

export async function signup(input: SignupInput): Promise<User> {
  const { user } = await apiRequest<{ user: User }>('/auth/register', {
    method: 'POST',
    body: input,
  });
  return user;
}

export function logout(): Promise<void> {
  return apiRequest<void>('/auth/logout', { method: 'POST' });
}
