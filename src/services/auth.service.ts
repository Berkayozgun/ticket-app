// Authentication service for user login, registration, and session lifecycle management.
import axios from "axios";
import type { SanitizedUser } from "../slices/userSlice";

const API_URL = "http://localhost:3001/auth";
const TOKEN_STORAGE_KEY = "auth_token";

let sessionVersion = 0;

export function getSessionVersion(): number {
  return sessionVersion;
}

export function getAuthToken(): string | null {
  return sessionStorage.getItem(TOKEN_STORAGE_KEY);
}

export function installAuthInterceptor(onUnauthorized: () => void): () => void {
  const interceptorId = axios.interceptors.response.use(
    (response) => response,
    (error) => {
      const requestUrl: string = error?.config?.url || "";
      const isLoginRequest = requestUrl.endsWith("/auth/login");
      if (axios.isAxiosError(error) && error.response?.status === 401 && !isLoginRequest) {
        AuthService.logout();
        onUnauthorized();
      }
      return Promise.reject(error);
    }
  );

  return () => {
    axios.interceptors.response.eject(interceptorId);
  };
}

const AuthService = {
  login: async (email: string, password: string) => {
    const attemptVersion = ++sessionVersion;
    try {
      const response = await axios.post(`${API_URL}/login`, {
        email,
        password,
      });
      if (attemptVersion !== sessionVersion) {
        return { success: false, stale: true };
      }
      if (response.data?.token) {
        sessionStorage.setItem(TOKEN_STORAGE_KEY, response.data.token);
      }
      return response.data;
    } catch (error) {
      if (attemptVersion === sessionVersion) {
        sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      }
      if (axios.isAxiosError(error)) {
        console.error("Login Failed:", error.message);
      } else {
        console.error("Login Failed");
      }
      throw new Error("Login failed");
    }
  },
  register: async (
    email: string,
    password: string,
    ad: string,
    soyad: string,
    tcNo: string,
    gender: string,
    dob: Date
  ) => {
    try {
      const response = await axios.post(`${API_URL}/register`, {
        email,
        password,
        ad,
        soyad,
        tcNo,
        gender,
        dob,
      });
      return response.data;
    } catch (error) {
      if (error instanceof Error) {
        console.error("Registration Failed:", error.message);
      } else {
        console.error("Registration Failed");
      }
      throw new Error("Registration failed");
    }
  },
  logout: () => {
    ++sessionVersion;
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  },
  getMe: async (): Promise<SanitizedUser | null> => {
    const token = getAuthToken();
    if (!token) {
      return null;
    }
    const attemptVersion = sessionVersion;
    try {
      const response = await axios.get(`${API_URL}/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (attemptVersion !== sessionVersion) {
        return null;
      }
      return response.data.user as SanitizedUser;
    } catch (error) {
      if (attemptVersion === sessionVersion) {
        sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      }
      if (error instanceof Error) {
        console.error("Error fetching current user:", error.message);
      } else {
        console.error("Error fetching current user");
      }
      return null;
    }
  },
};

export default AuthService;
