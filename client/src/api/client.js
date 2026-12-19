import axios from 'axios';

export const TOKEN_KEY = 'clearx_token';

// All API calls go through this instance.
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? 'http://localhost:4000',
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// A 401 anywhere (except the login call itself) means the session is over: clear it and go to login.
api.interceptors.response.use(
  (res) => res,
  (error) => {
    const isLogin = error.config?.url?.includes('/auth/login');
    if (error.response?.status === 401 && !isLogin) {
      localStorage.removeItem(TOKEN_KEY);
      if (window.location.pathname !== '/login') window.location.assign('/login');
    }
    return Promise.reject(error);
  },
);

// Pulls {path, message} items out of the standard error shape.
export function apiError(error) {
  const e = error?.response?.data?.error;
  return {
    code: e?.code ?? 'NETWORK_ERROR',
    message: e?.message ?? 'Cannot reach the server',
    details: e?.details ?? [],
  };
}

// Downloads a file from the API with the auth header attached (a plain <a href> can't send it).
export async function downloadFile(path, fileName) {
  const res = await api.get(path, { responseType: 'blob' });
  const url = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
