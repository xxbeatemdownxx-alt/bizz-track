import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import './index.css';
import App from './App';
import { seedIfEmpty } from './lib/db';

registerSW({ immediate: true });
// Ask the browser not to evict our data under storage pressure.
navigator.storage?.persist?.().catch(() => {});

seedIfEmpty().finally(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
