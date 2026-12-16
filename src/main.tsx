import React from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      registration?.update().catch(() => {});
    },
  });
}

interface ErrorBoundaryState {
  error: Error | null;
}

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[#0A101C] text-[#F1F4F9]">
          <div className="max-w-md w-full rounded-lg border border-[#1F2D44] bg-[#121B2B] p-6 space-y-4">
            <h1 className="text-lg font-bold text-white">Uygulama yüklenirken bir hata oluştu</h1>
            <p className="text-xs font-mono text-red-400 break-words">
              {this.state.error.message}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 rounded-md bg-[#C8A055] text-[#0A101C] text-sm font-bold cursor-pointer"
              >
                Sayfayı Yenile
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    Object.keys(localStorage)
                      .filter((k) => k.startsWith('dsm_'))
                      .forEach((k) => localStorage.removeItem(k));
                  } catch {
                    localStorage.removeItem('dsm_active_proj');
                  }
                  window.location.reload();
                }}
                className="px-4 py-2 rounded-md border border-[#2B3D5A] text-neutral-200 text-sm font-semibold cursor-pointer"
              >
                Önbelleği Temizle
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function mountApp() {
  const container = document.getElementById('root');
  if (!container) return;
  createRoot(container).render(
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  );
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mountApp, { once: true });
} else {
  mountApp();
}
