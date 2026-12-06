import axios, { AxiosInstance, AxiosResponse } from 'axios';

const LOCAL_API_BASE_URL = 'http://localhost:8080/api/v1';
const PRODUCTION_API_BASE_URL = 'https://adminbackend.nutrivedha.render.app/api/v1';

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ||
  (import.meta.env.PROD ? PRODUCTION_API_BASE_URL : LOCAL_API_BASE_URL);

const EXPLICIT_MOCK = import.meta.env.VITE_USE_MOCK;
export const USE_MOCK =
  EXPLICIT_MOCK === 'true' || (!import.meta.env.PROD && EXPLICIT_MOCK !== 'false');

export const apiClient: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
  withCredentials: true,
});

// Request interceptor for Admin Auth token
apiClient.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('nv_admin_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor for error normalization and session expiration
apiClient.interceptors.response.use(
  (response: AxiosResponse) => response,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('nv_admin_token');
      localStorage.removeItem('nv_admin_data');
      if (window.location.pathname !== '/login') {
        window.location.href = '/login?session_expired=true';
      }
    }
    return Promise.reject(error);
  }
);
