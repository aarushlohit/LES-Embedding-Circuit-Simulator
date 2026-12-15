import './locale-guard.ts'; // must stay first: fixes navigator.language before any module calls Intl (T01)
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './App.tsx';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
