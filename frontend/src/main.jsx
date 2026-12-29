import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from './lib/auth';
import App from './App';
import ServerSetup from './pages/ServerSetup';
import { API_URL } from './lib/api';
import { handleBackButton, hideOpeningScreen, isApp } from './lib/native';
import './styles.css';

if (isApp) handleBackButton();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {isApp && !API_URL ? <ServerSetup /> : (
      <BrowserRouter>
        <AuthProvider>
          <App />
        </AuthProvider>
      </BrowserRouter>
    )}
  </StrictMode>
);

if (isApp) hideOpeningScreen();
