import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.js';
import { BUILD_NAME, IS_DEV } from './lib/env.js';
import { installDevConsole, log } from './lib/logger.js';
import { syncThemeFromPreference } from './domain/entities/ThemePreference.js';
import { applyPendingLocalPwaWipeIfNeeded } from './domain/entities/HubPairingContracts.js';
import { initLifecycleChannel } from './domain/services/PwaCleanRoomWipe.js';
import { I18nProvider, syncLocaleFromPreference } from './i18n/index.js';
import './index.css';

async function boot() {
  initLifecycleChannel();
  // Finish Clear / Unpair / Factory Reset before any openDB — live App connections
  // otherwise leave IndexedDB blocked and kids/quests reappear after reload.
  try {
    const wiped = await applyPendingLocalPwaWipeIfNeeded();
    if (wiped) {
      log.info('[TappyHeroes] applied pending local storage wipe before boot');
    }
  } catch (e) {
    console.warn('[TappyHeroes] pending local wipe failed', e);
  }

  installDevConsole();
  syncThemeFromPreference();
  syncLocaleFromPreference();
  log.info(`[TappyHeroes] companion boot build=${BUILD_NAME} dev=${IS_DEV}`);

  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <BrowserRouter>
        <I18nProvider>
          <App />
        </I18nProvider>
      </BrowserRouter>
    </React.StrictMode>
  );
}

// No top-level await — Vite production targets (safari14 / chrome87) reject it.
// Wipe still runs inside boot() before React mounts / openDB; e2e waits on
// pendingLocalWipe / ?local_wipe=1 rather than document load alone.
void boot().catch((e) => {
  console.error('[TappyHeroes] boot failed', e);
});
