import axios, { type AxiosInstance } from "axios";
import { useAuthStore } from "@/store/useAuthStore";

const api: AxiosInstance = axios.create({
  baseURL: import.meta.env.VITE_API_URL,
  timeout: 10000,
});

api.interceptors.request.use(
  (config) => {
    // If the request indicates skipAuth we will not attach Authorization header.
    // Some public endpoints (e.g. public game play/endpoints) don't need token and an invalid
    // token can cause backend to return 401 which breaks the FE call flow for public logic.
    const skipAuth = config.headers && (config.headers['X-Skip-Auth'] || config.headers['x-skip-auth']);
    if (!skipAuth) {
      const token = useAuthStore.getState().token;
      if (token && config.headers) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    } else {
      // Remove the skip header before sending it to server
      if (config.headers) {
        delete config.headers['X-Skip-Auth'];
        delete config.headers['x-skip-auth'];
      }
    }
    return config;
  },
  (err) => Promise.reject(err),
);

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      const { logout } = useAuthStore.getState();
      logout();
      window.location.href = "/login";
    }
    return Promise.reject(err);
  },
);

export default api;
