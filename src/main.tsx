// Precisa vir antes de qualquer import que crie schemas Zod (CSP sem 'unsafe-eval').
import './lib/zodConfig';
import './animations.css';
import './index.css';

import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';

import App from './App';
import { ThemeProvider } from './contexts/ThemeContext';
import { clearPendingInviteToken, setPendingInviteToken } from './lib/pendingInvite';
import { initGlobalClickProtection } from './lib/preventDoubleClick';
import { captureUrlSecrets } from './lib/urlSecrets';

// Antes de tudo: tokens de uso único (reset, verificação, convite) saem da barra de endereço antes
// de carregar chunks, renovar a sessão ou o service worker ver a URL.
captureUrlSecrets(setPendingInviteToken, clearPendingInviteToken);

// Inicializa proteção global contra cliques duplos em botões
initGlobalClickProtection();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </ThemeProvider>
  </React.StrictMode>
);

// Registrar Service Worker para PWA
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((registration) => {
        if (import.meta.env.DEV) {
          console.log('✅ Service Worker registrado com sucesso:', registration.scope);
        }

        // Verificar atualizações quando o usuário retorna à aba
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            registration.update().catch(() => {});
          }
        });
      })
      .catch((error) => {
        if (import.meta.env.DEV) {
          console.error('❌ Falha ao registrar Service Worker:', error);
        }
      });

    // Detectar quando o app está pronto para instalação
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let deferredPrompt: any = null;
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredPrompt = e;
      if (import.meta.env.DEV) console.log('💡 App pronto para instalação');

      // Você pode criar um botão de instalação aqui
      // e usar deferredPrompt.prompt() quando o usuário clicar
    });

    // Detectar quando o app foi instalado
    window.addEventListener('appinstalled', () => {
      if (import.meta.env.DEV) console.log('🎉 PWA instalado com sucesso!');
      if (deferredPrompt) {
        deferredPrompt = null;
      }
    });
  });
}
