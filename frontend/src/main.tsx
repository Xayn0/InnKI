import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/app/App';
import { boot } from '@/app/boot';
import '@/styles/globals.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

boot();
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
