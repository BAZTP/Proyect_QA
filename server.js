import { createServer } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { encode } from '@msgpack/msgpack';

const MAX_UPLOAD = 12 * 1024 * 1024;
const BYTES_PER_SECOND = 48_000;
const ANDROID_ORIGIN = 'https://appassets.androidplatform.net';
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/android.js', ['android.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/manifest.webmanifest', ['manifest.webmanifest', 'application/manifest+json']],
  ['/icon-192.png', ['icon-192.png', 'image/png']],
  ['/icon-512.png', ['icon-512.png', 'image/png']],
]);

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function authorized(header, password) {
  if (!password) return true;
  const hash = (value) => createHash('sha256').update(value).digest();
  const expected = 'Basic ' + Buffer.from('eco:' + password, 'utf8').toString('base64');
  return timingSafeEqual(hash(header || ''), hash(expected));
}

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > MAX_UPLOAD + 32_768) {
      request.resume();
      throw new RequestError(413, 'El archivo supera los 12 MB.');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

function cleanText(form, field, maximum, label) {
  const value = form.get(field);
  if (typeof value !== 'string' || !value.trim() || value.length > maximum) {
    throw new RequestError(400, `${label} debe contener entre 1 y ${maximum} caracteres.`);
  }
  return value.trim();
}

async function parseInput(request) {
  const type = request.headers['content-type'] || '';
  if (!type.startsWith('multipart/form-data;')) {
    throw new RequestError(415, 'Envía la muestra y el texto desde el formulario.');
  }
  if (Number(request.headers['content-length']) > MAX_UPLOAD + 32_768) {
    request.resume();
    throw new RequestError(413, 'El archivo supera los 12 MB.');
  }
  const body = await readBody(request);
  let form;
  try {
    form = await new Response(body, { headers: { 'content-type': type } }).formData();
  } catch {
    throw new RequestError(400, 'El formulario llegó incompleto.');
  }
  if (form.get('consent') !== 'yes') {
    throw new RequestError(400, 'Confirma que tienes permiso para usar esta voz.');
  }
  const sample = form.get('sample');
  if (!(sample instanceof File) || sample.size === 0) {
    throw new RequestError(400, 'Graba o sube un fragmento de voz.');
  }
  if (sample.size > MAX_UPLOAD) throw new RequestError(413, 'El archivo supera los 12 MB.');
  return {
    sample: Buffer.from(await sample.arrayBuffer()),
    transcript: cleanText(form, 'transcript', 700, 'La transcripción'),
    text: cleanText(form, 'text', 500, 'El texto nuevo'),
  };
}

function normalizeSample(sample, signal) {
  return new Promise((resolve, reject) => {
    const ffmpeg = spawn('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-protocol_whitelist', 'pipe',
      '-i', 'pipe:0', '-map', '0:a:0', '-vn', '-t', '31',
      '-ac', '1', '-ar', '24000', '-f', 's16le', 'pipe:1',
    ], {
      stdio: ['pipe', 'pipe', 'ignore'],
      signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
      killSignal: 'SIGKILL',
    });
    const chunks = [];
    let size = 0;
    ffmpeg.stdout.on('data', (chunk) => {
      size += chunk.length;
      if (size > BYTES_PER_SECOND * 31) ffmpeg.kill('SIGKILL');
      else chunks.push(chunk);
    });
    ffmpeg.stdin.on('error', () => {});
    ffmpeg.on('error', (error) => {
      if (error.code === 'ENOENT') {
        reject(new RequestError(503, 'Falta FFmpeg en el servidor.'));
      } else reject(new RequestError(422, 'No se pudo procesar la muestra de audio.'));
    });
    ffmpeg.on('close', (code) => {
      if (code !== 0) return reject(new RequestError(422, 'No se pudo leer el audio. Prueba con WAV, MP3 o M4A.'));
      if (size < BYTES_PER_SECOND * 3 || size > BYTES_PER_SECOND * 30) {
        return reject(new RequestError(422, 'La muestra debe durar entre 3 y 30 segundos.'));
      }

      const header = Buffer.alloc(44);
      header.write('RIFF', 0);
      header.writeUInt32LE(size + 36, 4);
      header.write('WAVEfmt ', 8);
      header.writeUInt32LE(16, 16);
      header.writeUInt16LE(1, 20);
      header.writeUInt16LE(1, 22);
      header.writeUInt32LE(24000, 24);
      header.writeUInt32LE(BYTES_PER_SECOND, 28);
      header.writeUInt16LE(2, 32);
      header.writeUInt16LE(16, 34);
      header.write('data', 36);
      header.writeUInt32LE(size, 40);
      resolve(Buffer.concat([header, ...chunks], size + 44));
    });
    ffmpeg.stdin.end(sample);
  });
}

async function synthesize(apiKey, input, signal, requestProvider) {
  const audio = await normalizeSample(input.sample, signal);
  try {
    const result = await requestProvider('https://api.fish.audio/v1/tts', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + apiKey,
        'content-type': 'application/msgpack',
        model: 's2.1-pro-free',
      },
      body: encode({
        text: input.text,
        references: [{ audio, text: input.transcript }],
        format: 'mp3',
      }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(90_000)]),
    });
    if (result.ok && result.body) {
      const chunks = [];
      let size = 0;
      for await (const chunk of result.body) {
        size += chunk.length;
        if (size > 8 * 1024 * 1024) break;
        chunks.push(chunk);
      }
      if (size >= 3 && size <= 8 * 1024 * 1024) {
        const mp3 = Buffer.concat(chunks, size);
        const hasId3 = mp3.subarray(0, 3).equals(Buffer.from('ID3'));
        const hasFrame = mp3[0] === 0xff && (mp3[1] & 0xe0) === 0xe0;
        if (hasId3 || hasFrame) return mp3;
      }
    }
    if (result.body && !result.bodyUsed) await result.body.cancel();
    if ([401, 402, 403].includes(result.status)) {
      throw new RequestError(503, 'Revisa la clave, permisos o saldo de Fish Audio.');
    }
    if (result.status === 429) throw new RequestError(429, 'El motor está ocupado. Intenta de nuevo en unos segundos.');
    throw new RequestError(502, 'El motor de voz no devolvió un audio válido.');
  } catch (error) {
    if (error instanceof RequestError) throw error;
    if (error.name === 'TimeoutError') throw new RequestError(504, 'El motor tardó demasiado. Intenta con un texto más corto.');
    throw new RequestError(502, 'No se pudo conectar con el motor de voz.');
  }
}

export function createApp({ apiKey, password, requestProvider = fetch } = {}) {
  let generating = false;
  return createServer({ requestTimeout: 30_000 }, async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy', "default-src 'self'; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    const json = (status, data) => {
      response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify(data));
    };
    const path = request.url?.split('?')[0];
    const androidApi = request.headers.origin === ANDROID_ORIGIN &&
      (path === '/api/status' || path === '/api/generate');
    if (androidApi) {
      response.setHeader('Access-Control-Allow-Origin', ANDROID_ORIGIN);
      response.setHeader('Vary', 'Origin');
      if (request.method === 'OPTIONS') {
        response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Eco-Request');
        response.writeHead(204);
        return response.end();
      }
    }
    try {
      if (!authorized(request.headers.authorization, password)) {
        response.setHeader('WWW-Authenticate', 'Basic realm="Eco Estudio", charset="UTF-8"');
        return json(401, { error: 'Introduce el usuario eco y la contraseña del estudio.' });
      }

      if (request.method === 'GET' && path === '/api/status') {
        return json(200, { configured: Boolean(apiKey) });
      }
      if (request.method === 'GET' && assets.has(path)) {
        const [file, type] = assets.get(path);
        const content = await readFile(new URL('./public/' + file, import.meta.url));
        response.writeHead(200, { 'content-type': type });
        return response.end(content);
      }
      if (request.method !== 'POST' || path !== '/api/generate') {
        return json(404, { error: 'Ruta no encontrada.' });
      }
      if (request.headers['x-eco-request'] !== 'generate') {
        return json(403, { error: 'Abre el formulario del estudio para generar audio.' });
      }
      if (!apiKey) return json(503, { error: 'El servidor aún no tiene una clave de Fish Audio.' });
      if (generating) return json(429, { error: 'Hay una generación en curso. Intenta de nuevo en unos segundos.' });

      generating = true;
      const controller = new AbortController();
      response.once('close', () => controller.abort());
      try {
        const input = await parseInput(request);
        const result = await synthesize(apiKey, input, controller.signal, requestProvider);
        response.writeHead(200, { 'content-type': 'audio/mpeg', 'content-length': result.length });
        response.end(result);
      } finally {
        generating = false;
      }
    } catch (error) {
      if (response.destroyed) return;
      json(error.status || 500, { error: error.status ? error.message : 'Ocurrió un error interno.' });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { FISH_AUDIO_API_KEY: apiKey, APP_PASSWORD: password, HOST: host = '127.0.0.1', PORT: port = '3000' } = process.env;
  if (apiKey && !['127.0.0.1', '::1', 'localhost'].includes(host) && (!password || password.length < 16)) {
    throw new Error('Configura APP_PASSWORD con al menos 16 caracteres para exponer el motor por HTTPS.');
  }
  createApp({ apiKey, password }).listen(Number(port), host, () => {
    console.log(`Eco Estudio disponible en http://${host}:${port}`);
  });
}
