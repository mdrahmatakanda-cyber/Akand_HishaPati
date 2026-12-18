import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// Vite preload ব্যর্থ হলে (নতুন deploy-এর পর পুরনো chunk) session-এ
// একবার reload — ব্যবহারকারী এরর পেজ দেখবে না।
window.addEventListener('vite:preloadError', (event) => {
  try {
    if (!sessionStorage.getItem('hisabpati-chunk-reloaded')) {
      sessionStorage.setItem('hisabpati-chunk-reloaded', '1');
      event.preventDefault();
      window.location.reload();
    }
  } catch { /* ignore */ }
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
