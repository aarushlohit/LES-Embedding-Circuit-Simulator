import './locale-guard.ts'; // must stay first: fixes navigator.language before any module calls Intl (T01)
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './App.tsx';

// Apply the saved (or system) theme before the first paint so the start page matches the dashboard.
{ const d = document.documentElement.dataset; const t = localStorage.getItem('les.theme'); d.theme = t === 'dark' || t === 'light' ? t : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; }
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
