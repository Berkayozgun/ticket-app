import { describe, it, expect, beforeEach, vi } from 'vitest';
import axios from 'axios';
import AuthService, {
  getAuthToken,
  installAuthInterceptor,
} from '../src/services/auth.service';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, val: string) => {
      store.set(key, String(val));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

describe('Frontend Session Lifecycle', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    (globalThis as unknown as { sessionStorage: ReturnType<typeof createMemoryStorage> }).sessionStorage =
      createMemoryStorage();
    AuthService.logout();
  });

  it('clears previous token when login fails', async () => {
    sessionStorage.setItem('auth_token', 'previous-user-token');
    vi.spyOn(axios, 'post').mockRejectedValueOnce(new Error('Invalid credentials'));

    await expect(AuthService.login('user@example.com', 'wrong')).rejects.toThrow('Login failed');
    expect(getAuthToken()).toBeNull();
  });

  it('prevents stale async getMe response from restoring session after logout', async () => {
    sessionStorage.setItem('auth_token', 'user-a-token');

    let resolveGetMe!: (value: unknown) => void;
    vi.spyOn(axios, 'get').mockReturnValueOnce(
      new Promise((resolve) => {
        resolveGetMe = resolve;
      }) as ReturnType<typeof axios.get>
    );

    const pendingGetMe = AuthService.getMe();
    AuthService.logout();
    resolveGetMe({ data: { user: { id: '1', email: 'a@example.com', gender: 'female' } } });

    const user = await pendingGetMe;
    expect(user).toBeNull();
    expect(getAuthToken()).toBeNull();
  });

  it('clears token and invokes unauthorized handler on HTTP 401', async () => {
    sessionStorage.setItem('auth_token', 'expired-token');
    const onUnauthorized = vi.fn();
    const eject = installAuthInterceptor(onUnauthorized);

    try {
      const adapterSpy = vi.fn().mockRejectedValue({
        isAxiosError: true,
        config: { url: 'http://localhost:3001/auth/me' },
        response: { status: 401 },
      });
      axios.defaults.adapter = adapterSpy as unknown as typeof axios.defaults.adapter;

      await expect(axios.get('http://localhost:3001/auth/me')).rejects.toBeDefined();
      expect(getAuthToken()).toBeNull();
      expect(onUnauthorized).toHaveBeenCalledTimes(1);
    } finally {
      eject();
    }
  });
});
