import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { AccountGate } from './components/AccountGate';
import { PatternLoading } from './components/PatternLoading';
import './index.css';
import './studio.css';
import './silk.css';

const Studio = lazy(() => import('./App'));

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  // Returning installations may still be controlled by the original Workbox
  // worker. Ask the browser to fetch its retirement script; new visitors never
  // register a worker.
  void navigator.serviceWorker.getRegistration().then((registration) => {
    const url = registration?.active?.scriptURL;
    if (url === new URL('/sw.js', location.origin).href) return registration?.update();
  }).catch(() => {});
}

createRoot(document.getElementById('root')!).render(
  <AccountGate>
    <Suspense fallback={<main className="account-entry"><PatternLoading title="Opening your studio…" /></main>}>
      <Studio />
    </Suspense>
  </AccountGate>,
);
