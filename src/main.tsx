import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import {AccountGate} from './components/AccountGate';
import './index.css';

if (import.meta.env.PROD && import.meta.env.MODE !== 'portable' && 'serviceWorker' in navigator) {
  void import('virtual:pwa-register').then(({ registerSW }) => registerSW({ immediate: true }));
}

createRoot(document.getElementById('root')!).render(<AccountGate><App /></AccountGate>);
