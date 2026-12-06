import axios, { AxiosInstance, AxiosRequestConfig, AxiosResponse } from 'axios';

const LOCAL_API_BASE_URL = 'http://localhost:8080/api/v1';
const PRODUCTION_API_BASE_URL = 'https://userbackend.nutrivedha.render.app/api/v1';

const BASE_URL =
  import.meta.env.VITE_API_BASE_URL ||
  (import.meta.env.PROD ? PRODUCTION_API_BASE_URL : LOCAL_API_BASE_URL);

export const isMockEnabled = (): boolean => {
  const explicit = import.meta.env.VITE_USE_MOCK;
  if (explicit === 'true') return true;
  if (explicit === 'false') return false;
  return !import.meta.env.PROD && !import.meta.env.VITE_API_BASE_URL;
};

// Create configured Axios instance
const apiClient: AxiosInstance = axios.create({
  baseURL: BASE_URL,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request Interceptor: Attach JWT Token if available
apiClient.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('nv_user_token');
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response Interceptor: Centralized error handling
apiClient.interceptors.response.use(
  (response: AxiosResponse) => response,
  (error) => {
    if (error.response?.status === 401) {
      // Session expired or revoked
      localStorage.removeItem('nv_user_token');
      localStorage.removeItem('nv_user_data');
      if (window.location.pathname !== '/login' && window.location.pathname !== '/') {
        window.location.href = '/login?expired=true';
      }
    }
    return Promise.reject(error);
  }
);

export default apiClient;
