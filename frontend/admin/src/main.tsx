import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { VercelAnalytics } from '@shared';
import App from './App';
import './styles/index.css';

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Failed to find root element in admin index.html');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
    <VercelAnalytics />
  </StrictMode>
);
