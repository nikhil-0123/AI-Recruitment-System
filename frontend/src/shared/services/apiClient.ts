import axios, { AxiosError, type InternalAxiosRequestConfig } from "axios";
import {
  getAccessToken,
  getRefreshToken,
  removeTokens,
  setAccessToken,
  setRefreshToken,
} from "./tokenManager";
import { ApiError } from "@/shared/types";

const baseURL = import.meta.env.VITE_API_BASE_URL;
const timeoutStr = import.meta.env.VITE_API_TIMEOUT;

if (!baseURL) {
  throw new Error("VITE_API_BASE_URL is not defined in environment variables. Fail fast.");
}

const timeout = parseInt(timeoutStr, 10);
if (isNaN(timeout)) {
  throw new Error("VITE_API_TIMEOUT is invalid or missing in environment variables. Fail fast.");
}

interface RetryableRequestConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

interface RefreshTokenResponse {
  access_token: string;
  refresh_token?: string;
}

const AUTH_EXCLUDED_PATHS = ["auth/login", "auth/register", "auth/refresh"] as const;

function isAuthExcludedUrl(url?: string): boolean {
  if (!url) {
    return false;
  }
  const normalized = url.split("?")[0].replace(/^\/+/, "");
  return AUTH_EXCLUDED_PATHS.some(
    (path) => normalized === path || normalized.endsWith(`/${path}`)
  );
}

let refreshPromise: Promise<string> | null = null;

async function refreshAccessToken(): Promise<string> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const refreshToken = getRefreshToken();
      if (!refreshToken) {
        throw new Error("Missing refresh token");
      }

      const refreshUrl = `${baseURL.replace(/\/+$/, "")}/auth/refresh`;
      const response = await axios.post<RefreshTokenResponse>(
        refreshUrl,
        { refresh_token: refreshToken },
        {
          timeout,
          headers: {
            "Content-Type": "application/json",
          },
        }
      );

      const { access_token, refresh_token } = response.data;
      setAccessToken(access_token);
      if (refresh_token) {
        setRefreshToken(refresh_token);
      }

      return access_token;
    })().finally(() => {
      refreshPromise = null;
    });
  }

  return refreshPromise;
}

export const apiClient = axios.create({
  baseURL,
  timeout,
  headers: {
    "Content-Type": "application/json",
  },
});

// Request Interceptor
apiClient.interceptors.request.use(
  (config) => {
    const token = getAccessToken();
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response Interceptor
apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    let message = error.message || "An unexpected error occurred";
    const status = error.response?.status || 500;

    if (error.response?.data && typeof error.response.data === "object") {
      const data = error.response.data as Record<string, unknown>;
      if (typeof data.detail === "string") {
        message = data.detail;
      } else if (typeof data.message === "string") {
        message = data.message;
      }
    }

    const originalRequest = error.config as RetryableRequestConfig | undefined;

    if (
      status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !isAuthExcludedUrl(originalRequest.url)
    ) {
      originalRequest._retry = true;
      try {
        const newAccessToken = await refreshAccessToken();
        if (originalRequest.headers) {
          originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
        }
        return apiClient(originalRequest);
      } catch {
        removeTokens();
        if (
          typeof window !== "undefined" &&
          window.location.pathname !== "/login" &&
          window.location.pathname !== "/register"
        ) {
          window.location.assign("/login");
        }
      }
    }

    return Promise.reject(new ApiError(message, status));
  }
);
