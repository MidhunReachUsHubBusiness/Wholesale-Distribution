import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { bootstrapApiClient } from './services/api/bootstrap';
import App from './App';
import './index.css';

void bootstrapApiClient().then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
