import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster, toast } from 'sonner';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import { I18nProvider } from './lib/i18n';
import { SessionProvider } from './hooks/useSession';
import './styles/index.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 20_000, retry: 1, refetchOnWindowFocus: true },
    // Fail fast when offline: a financial action is never queued or shown as done before the server accepts it.
    mutations: { networkMode: 'always', retry: 0 },
  },
});

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  const update = registerSW({
    onNeedRefresh() {
      toast('A new version is ready', { duration: Infinity, action: { label: 'Update', onClick: () => update(true) } });
    },
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
          <SessionProvider>
            <App />
          </SessionProvider>
        </BrowserRouter>
        <Toaster position="top-center" richColors closeButton toastOptions={{ style: { fontFamily: 'Manrope Variable, sans-serif' } }} />
      </I18nProvider>
    </QueryClientProvider>
  </React.StrictMode>,
);
