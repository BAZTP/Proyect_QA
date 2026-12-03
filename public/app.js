import { connectAndroid, installAndroidDownload, isAndroid, studioRequest } from './android.js';

const byId = (id) => document.getElementById(id);
const form = byId('studio');
const record = byId('record');
const file = byId('file');
const transcript = byId('transcript');
const text = byId('text');
const consent = byId('consent');
const generate = byId('generate');
const sampleAudio = byId('sample-audio');
const resultAudio = byId('generated-audio');
const download = byId('download');

let sample;
let sampleUrl;
let resultUrl;
let recorder;
let microphone;
let recordingTimer;
let requestingMic = false;
let configured = false;
let busy = false;

function message(value, error = false) {
  const status = byId('message');
  status.textContent = value;
  status.toggleAttribute('data-error', error);
}

function updateControls() {
  const recording = Boolean(recorder);
  record.disabled = busy || requestingMic || !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder;
  file.disabled = busy || requestingMic || recording;
  byId('remove-sample').disabled = busy || requestingMic || recording;
  transcript.disabled = busy;
  text.disabled = busy;
  consent.disabled = busy;
  generate.disabled = !configured || !sample || busy || requestingMic || recording;
  generate.textContent = busy ? 'Generando audio…' : 'Generar audio';
}

function resetAudio(audio, url) {
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  if (url) URL.revokeObjectURL(url);
}

function setSample(nextFile) {
  resetAudio(sampleAudio, sampleUrl);
  sample = nextFile;
  sampleUrl = sample ? URL.createObjectURL(sample) : undefined;
  byId('sample-player').hidden = !sample;
  byId('sample-info').textContent = sample?.name || 'Hasta 12 MB';
  transcript.value = '';
  consent.checked = false;
  if (sampleUrl) sampleAudio.src = sampleUrl;
  updateControls();
}

function clearResult() {
  resetAudio(resultAudio, resultUrl);
  resultUrl = undefined;
  download.removeAttribute('href');
  byId('result').hidden = true;
}

function stopMicrophone() {
  clearTimeout(recordingTimer);
  microphone?.getTracks().forEach((track) => track.stop());
  microphone = undefined;
  record.textContent = 'Grabar';
}

file.addEventListener('change', () => {
  const selected = file.files[0];
  file.value = '';
  if (!selected) return;
  if (!selected.size || selected.size > 12 * 1024 * 1024) {
    message('El archivo debe contener audio y ocupar como máximo 12 MB.', true);
    return;
  }
  setSample(selected);
  message('');
});
sampleAudio.addEventListener('error', () => {
  if (sample) message('El navegador no puede previsualizar este archivo. Puedes probar con WAV o MP3.', true);
});
byId('remove-sample').addEventListener('click', () => {
  setSample(undefined);
  message('Muestra eliminada.');
  record.disabled ? file.focus() : record.focus();
});
byId('remove-result').addEventListener('click', () => {
  clearResult();
  message('Audio eliminado del estudio.');
  text.focus();
});
text.addEventListener('input', () => {
  byId('count').textContent = text.value.length + ' / 500';
});

record.addEventListener('click', async () => {
  if (recorder?.state === 'recording') {
    recorder.stop();
    record.disabled = true;
    return;
  }

  requestingMic = true;
  updateControls();
  message('');
  try {
    microphone = await navigator.mediaDevices.getUserMedia({ audio: true });
    const activeRecorder = new MediaRecorder(microphone);
    const chunks = [];
    let failed = false;
    activeRecorder.addEventListener('dataavailable', (event) => {
      if (event.data.size) chunks.push(event.data);
    });
    activeRecorder.addEventListener('error', () => {
      failed = true;
      message('Se interrumpió la grabación. Vuelve a intentarlo.', true);
    });
    activeRecorder.addEventListener('stop', () => {
      stopMicrophone();
      recorder = undefined;
      if (!failed && chunks.length) {
        const type = chunks[0].type || activeRecorder.mimeType;
        const extension = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
        setSample(new File(chunks, 'Grabación.' + extension, { type }));
        message('Grabación lista. Escribe lo que se escucha en la muestra.');
      } else if (!failed) {
        message('La grabación quedó vacía. Inténtalo de nuevo.', true);
      }
      updateControls();
    });
    activeRecorder.start();
    recorder = activeRecorder;
    record.textContent = 'Detener grabación';
    byId('sample-info').textContent = 'Grabando… límite de 30 segundos.';
    recordingTimer = setTimeout(() => {
      if (activeRecorder.state === 'recording') activeRecorder.stop();
    }, 29_500);
  } catch {
    stopMicrophone();
    message('No se pudo acceder al micrófono. Revisa el permiso o sube un audio.', true);
  } finally {
    requestingMic = false;
    updateControls();
  }
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (generate.disabled) return;
  if (!transcript.value.trim() || !text.value.trim()) {
    message('Completa la transcripción y el texto nuevo.', true);
    return;
  }

  const body = new FormData();
  body.set('sample', sample);
  body.set('transcript', transcript.value.trim());
  body.set('text', text.value.trim());
  body.set('consent', consent.checked ? 'yes' : 'no');
  busy = true;
  updateControls();
  message('Enviando la muestra y generando el audio. Puede tardar hasta un minuto y medio.');
  try {
    const response = await studioRequest('/api/generate', {
      method: 'POST',
      headers: { 'X-Eco-Request': 'generate' },
      body,
      signal: AbortSignal.timeout(120_000),
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(result.error || 'No se pudo generar el audio.');
    }
    const output = await response.blob();
    if (output.type !== 'audio/mpeg' || !output.size) throw new Error('El servidor no devolvió un MP3 válido.');
    clearResult();
    resultUrl = URL.createObjectURL(output);
    resultAudio.src = resultUrl;
    download.href = resultUrl;
    byId('result').hidden = false;
    message('Tu audio está listo.');
  } catch (error) {
    message(error.name === 'TimeoutError' ? 'La solicitud tardó demasiado. Intenta de nuevo.' : error.message, true);
  } finally {
    busy = false;
    updateControls();
  }
});

const install = byId('install');
let installPrompt;
window.addEventListener('beforeinstallprompt', (event) => {
  if (isAndroid) return;
  event.preventDefault();
  installPrompt = event;
  install.hidden = false;
});
install.addEventListener('click', () => {
  if (installPrompt) installPrompt.prompt();
  installPrompt = undefined;
  install.hidden = true;
});

updateControls();
const engine = byId('engine');
function refreshEngine(pending = false) {
  configured = false;
  updateControls();
  engine.hidden = false;
  engine.textContent = pending ? 'Conectando con el servidor…' : 'Configura el servidor para generar audio dentro de la app.';
  if (!pending) return;

  return studioRequest('/api/status')
  .then(async (response) => {
    if (!response.ok) throw new Error(response.status === 401 ? 'Revisa la contraseña del estudio.' : 'Servidor no disponible.');
    const status = await response.json();
    configured = status.configured;
    engine.hidden = configured;
    engine.textContent = 'Puedes probar la grabación o carga. La generación se activa cuando se configura Fish Audio en el servidor.';
    updateControls();
  })
  .catch((error) => {
    engine.textContent = error.name === 'TypeError' || error.name === 'TimeoutError'
      ? 'No se pudo conectar. Comprueba la dirección HTTPS y vuelve a intentarlo.'
      : error.message;
    throw error;
  });
}

if (isAndroid) {
  connectAndroid(refreshEngine);
  installAndroidDownload(download, () => resultUrl, message);
} else {
  refreshEngine(true).catch(() => {});
}
