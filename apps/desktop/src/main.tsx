import './locale-guard.ts'; // must stay first: fixes navigator.language before any module calls Intl (T01)
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './App.tsx';

// Apply the theme before the first paint so the start page matches the dashboard. The chalkboard ('dark') is the default; installs from before it
// existed switch to it once, and any later choice is kept.
{ const d = document.documentElement.dataset; if (!localStorage.getItem('les.chalk')) { localStorage.setItem('les.chalk', '1'); localStorage.setItem('les.theme', 'dark'); } d.theme = localStorage.getItem('les.theme') === 'light' ? 'light' : 'dark'; }
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
