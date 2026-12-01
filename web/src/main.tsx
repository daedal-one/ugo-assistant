import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './ui/styles/base.css';
import './ui/styles/popover.css';
import { App } from './App';
import { session } from './core/session';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
session.start();
