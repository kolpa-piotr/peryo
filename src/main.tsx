import { render } from 'preact';
import './styles/app.css';
import { App } from './app';
import { getStore } from './data/store';

const root = document.getElementById('app')!;

getStore()
  .then((store) => render(<App store={store} />, root))
  .catch((err) => {
    console.error(err);
    root.textContent = 'Peryo could not open its storage on this device. Try closing and reopening the app.';
  });

// Offline support: register the service worker in production only
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js', { scope: './' }));
}
