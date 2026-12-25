import React from 'react';
import ReactDOM from 'react-dom/client';
import { AccountGate } from './account/AccountGate';
import { AppErrorBoundary } from './components/ui/AppErrorBoundary';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow/700.css';
import './index.css';
import './components/ui/shell.css';

// The labels in the hall and on the map are drawn once on a canvas, so the font has to be there by then
for (const weight of [500, 700]) void document.fonts.load(`${weight} 16px Barlow`, 'aą');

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
