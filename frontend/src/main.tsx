import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import './index.css';
import './styles/site.css';
import './styles/portal.css';
import { startMobileTables } from './utils/mobileTables';
import { reloadOnce } from './components/ErrorBoundary';

// Vite fires this when a code chunk from an older deploy can't be loaded: reload onto the new version.
window.addEventListener('vite:preloadError', (event) => {
  if (reloadOnce()) event.preventDefault();
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);

startMobileTables();
