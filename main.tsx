import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    (window as unknown as { __finecastDeferredPrompt?: Event }).__finecastDeferredPrompt = e;
    window.dispatchEvent(new CustomEvent('finecast:installable'));
  });

  window.addEventListener('appinstalled', () => {
    (window as unknown as { __finecastDeferredPrompt?: Event | null }).__finecastDeferredPrompt =
      null;
    (window as unknown as { __finecastAppInstalled?: boolean }).__finecastAppInstalled = true;
    window.dispatchEvent(new CustomEvent('finecast:installed'));
  });
}

registerSW({ immediate: true });

createRoot(document.getElementById('root')!).render(<App />);
