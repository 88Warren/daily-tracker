import axios from 'axios'

const api = axios.create({
  baseURL: '/api',
  headers: { 'Content-Type': 'application/json' },
  timeout: 5000, // fail after 5 s rather than hanging forever
})

// A 401 means the sign-in has ended (or never happened). The auth context listens and shows the login page.
api.interceptors.response.use(
  (r) => r,
  (error) => {
    if (error?.response?.status === 401 && !String(error.config?.url ?? '').startsWith('/auth')) {
      window.dispatchEvent(new Event('auth:expired'))
    }
    return Promise.reject(error)
  },
)
export default api
