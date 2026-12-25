import React from 'react';
import ReactDOM from 'react-dom/client';
import { AccountGate } from './account/AccountGate';
import { AppErrorBoundary } from './components/ui/AppErrorBoundary';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <AccountGate />
    </AppErrorBoundary>
  </React.StrictMode>
);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // ignore SW registration errors in dev / restricted environments
    });
  });
}
