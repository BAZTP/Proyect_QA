import { once } from 'node:events';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decode } from '@msgpack/msgpack';
import { createApp } from '../server.js';

function tone(seconds, format = 'wav') {
  return execFileSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-f', 'lavfi',
    '-i', 'sine=frequency=400', '-t', String(seconds), '-f', format, 'pipe:1',
  ]);
}

async function fixture(t, options) {
  const server = createApp(options).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}

function generate(url, audio, { consent = 'yes', password } = {}) {
  const body = new FormData();
  body.set('sample', new Blob([audio], { type: 'audio/wav' }), 'muestra.wav');
  body.set('text', 'Un texto completamente nuevo.');
  body.set('transcript', 'Transcripción de la muestra.');
  body.set('consent', consent);
  const headers = { 'X-Eco-Request': 'generate' };
  if (password) headers.Authorization = 'Basic ' + Buffer.from('eco:' + password).toString('base64');
  return fetch(url + '/api/generate', { method: 'POST', body, headers });
}

test('serves the app and reports an unconfigured engine', async (t) => {
  const url = await fixture(t);
  assert.match(await (await fetch(url)).text(), /Eco Estudio/);
  assert.deepEqual(await (await fetch(url + '/api/status')).json(), { configured: false });
  assert.equal((await generate(url, new Uint8Array([1]))).status, 503);
});

test('normalizes the sample, sends the exact transcript and returns provider MP3', async (t) => {
  const mp3 = tone(1, 'mp3');
  let providerCall;
  const url = await fixture(t, {
    apiKey: 'test-token',
    password: 'test-password',
    requestProvider: async (url, options) => {
      providerCall = { url, options };
      return new Response(mp3, { headers: { 'content-type': 'application/octet-stream' } });
    },
  });
  const wav = tone(4);
  assert.equal((await generate(url, wav)).status, 401);
  assert.equal((await generate(url, wav, { password: 'test-password', consent: 'no' })).status, 400);
  assert.equal((await generate(url, tone(1), { password: 'test-password' })).status, 422);
  assert.equal((await generate(url, new Uint8Array([1, 2]), { password: 'test-password' })).status, 422);
  assert.equal(providerCall, undefined);

  const response = await generate(url, wav, { password: 'test-password' });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'audio/mpeg');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), mp3);
  assert.equal(providerCall.url, 'https://api.fish.audio/v1/tts');
  assert.equal(providerCall.options.headers.authorization, 'Bearer test-token');
  assert.equal(providerCall.options.headers.model, 's2.1-pro-free');
  const payload = decode(providerCall.options.body);
  assert.equal(payload.text, 'Un texto completamente nuevo.');
  assert.equal(payload.references[0].text, 'Transcripción de la muestra.');
  const normalized = Buffer.from(payload.references[0].audio);
  assert.equal(normalized.toString('ascii', 0, 4), 'RIFF');
  assert.equal(normalized.readUInt32LE(24), 24000);
  assert.equal(normalized.readUInt32LE(40), 4 * 48000);
  assert.equal(payload.format, 'mp3');
});

test('allows Android API preflight and keeps password protection on the actual request', async (t) => {
  const url = await fixture(t, { password: 'test-password' });
  const origin = 'https://appassets.androidplatform.net';
  const preflight = await fetch(url + '/api/generate', {
    method: 'OPTIONS',
    headers: {
      Origin: origin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'authorization,x-eco-request',
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
  assert.match(preflight.headers.get('access-control-allow-headers'), /Authorization/);
  const response = await fetch(url + '/api/status', { headers: { Origin: origin } });
  assert.equal(response.status, 401);
  assert.equal(response.headers.get('access-control-allow-origin'), origin);
  const outside = await fetch(url + '/api/status', { headers: { Origin: 'https://example.com' } });
  assert.equal(outside.headers.get('access-control-allow-origin'), null);
});
