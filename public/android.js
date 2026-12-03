export const isAndroid = typeof window.EcoAndroid?.saveMp3 === 'function';

let endpoint;
let authorization;

export function studioRequest(path, options = {}) {
  if (!isAndroid) return fetch(path, options);
  const headers = new Headers(options.headers);
  if (authorization) headers.set('Authorization', authorization);
  return fetch(new URL(path, endpoint), {
    ...options,
    headers,
    mode: 'cors',
    credentials: 'omit',
    redirect: 'error',
    signal: options.signal ?? AbortSignal.timeout(10_000),
  });
}

export function connectAndroid(refreshEngine) {
  const panel = document.getElementById('android-connection');
  const address = document.getElementById('server-url');
  const password = document.getElementById('server-password');
  const button = document.querySelector('#server-form button');
  address.value = localStorage.getItem('eco-server') || '';
  panel.hidden = false;
  const hasPreview = window.EcoAndroid.hasPreview?.() === true;
  if (hasPreview) {
    document.getElementById('android-preview').hidden = false;
    document.getElementById('open-android-preview').addEventListener('click', () => {
      window.EcoAndroid.openPreview();
    });
  }
  panel.open = !hasPreview;
  refreshEngine(false);

  address.addEventListener('input', () => address.setCustomValidity(''));
  document.getElementById('server-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    let url;
    try {
      url = new URL(address.value.trim());
      if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
        throw new Error();
      }
    } catch {
      address.setCustomValidity('Escribe la dirección HTTPS del servidor, sin ruta ni credenciales.');
      address.reportValidity();
      return;
    }

    const encoded = new TextEncoder().encode('eco:' + password.value);
    endpoint = url.origin;
    authorization = password.value ? 'Basic ' + btoa(String.fromCharCode(...encoded)) : undefined;
    password.value = '';
    address.value = endpoint;
    localStorage.setItem('eco-server', endpoint);
    button.disabled = true;
    try {
      await refreshEngine(true);
      panel.open = false;
    } catch {
      panel.open = true;
    } finally {
      button.disabled = false;
    }
  });
}

export function installAndroidDownload(link, getUrl, message) {
  link.addEventListener('click', async (event) => {
    event.preventDefault();
    const url = getUrl();
    if (!url) return;
    try {
      const audio = await (await fetch(url)).blob();
      const reader = new FileReader();
      reader.addEventListener('load', () => {
        window.EcoAndroid.saveMp3(reader.result.split(',')[1]);
      });
      reader.addEventListener('error', () => message('No se pudo preparar la descarga.', true));
      reader.readAsDataURL(audio);
    } catch {
      message('No se pudo preparar la descarga.', true);
    }
  });
}
