import axios from 'axios';

declare module 'axios' {
  interface InternalAxiosRequestConfig {
    _busyRetries?: number;
  }
}

const api = axios.create({
  baseURL: '/api',
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    // 503 = the server is busy (a traffic peak) and asked us to retry. Reads are safe to repeat.
    const config = error.config;
    if (error.response?.status === 503 && config && (config.method ?? 'get') === 'get' && (config._busyRetries ?? 0) < 3) {
      config._busyRetries = (config._busyRetries ?? 0) + 1;
      await new Promise((r) => setTimeout(r, 1500 * config._busyRetries + Math.random() * 1000));
      return api(config);
    }
    if (error.response?.status === 401) {
      localStorage.removeItem('token');
      window.location.href = '/login';
    }
    return Promise.reject(error);
  }
);

export default api;
