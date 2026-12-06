import { render } from 'preact';
import './styles/app.css';
import { App } from './app';
import { getStore } from './data/store';
import { Sync } from './data/sync';
import { t } from './strings';

const root = document.getElementById('app')!;

getStore()
  .then(async (store) => {
    // If the other device ran "Delete everything", wipe this one too (spec: wipes both devices and the server).
    const sync = new Sync(store, async () => {
      await store.wipeEverything();
      alert(t.backup.remoteDeleted);
      location.reload();
    });
    render(<App store={store} sync={sync} />, root);
    await sync.init();
  })
  .catch((err) => {
    console.error(err);
    root.textContent = 'Peryo could not open its storage on this device. Try closing and reopening the app.';
  });

// Offline support: register the service worker in production only
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js', { scope: './' }));
}
