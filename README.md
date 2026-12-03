# Eco Estudio

App web instalable en el celular para generar voz sintética a partir de una muestra autorizada. La interfaz está en español y permite grabar o subir el fragmento, escucharlo, generar una frase nueva, reproducir el resultado y descargarlo en MP3.

## Arranque

Requisitos de servidor: Node.js 24, npm y FFmpeg en el PATH. Instala las dependencias y crea el archivo de configuración local.

```sh
npm ci
cp .env.example .env
npm start
```

Abre http://127.0.0.1:3000. La grabación funciona en localhost o HTTPS. Para usarla desde el celular, sirve la app por HTTPS y usa **Instalar** si aparece en el navegador. En iOS, abre la página en Safari y usa **Compartir → Agregar a inicio**.

## Activar la generación

1. Consigue una clave del servicio [Fish Audio](https://fish.audio/) y configura `FISH_AUDIO_API_KEY` en `.env`. Reinicia el servidor. La clave permanece en el servidor. El proveedor puede cobrar por las solicitudes.
2. Si el servidor debe escuchar fuera de localhost, configura `HOST=0.0.0.0`, `APP_PASSWORD` con al menos 16 caracteres y ponlo detrás de HTTPS. Usa el usuario `eco` y esa contraseña cuando el navegador los pida. Conserva en privado el servicio y sus credenciales.
3. Graba o sube entre 3 y 30 segundos de voz clara (hasta 12 MB). Escribe la transcripción exacta, escribe la frase nueva y confirma tu autorización. Con 10 a 30 segundos de voz clara suele mejorar el resultado.

El servidor valida y convierte la muestra a WAV mono, luego la envía con los textos al modelo `s2.1-pro` mediante la [API de síntesis de Fish Audio](https://docs.fish.audio/api-reference/endpoint/openapi-v1/text-to-speech). Usa una referencia por solicitud y devuelve un MP3. El servidor procesa los archivos en memoria y no crea un perfil de voz persistente. La app conserva la muestra y el último resultado en la pestaña. El botón de eliminación libera la copia de la app, mientras que las descargas se gestionan desde el dispositivo. Revisa las condiciones de Fish Audio para conocer el tratamiento de los datos recibidos por el proveedor.

## Pruebas

```sh
npm test
```

Las pruebas ejecutan FFmpeg y verifican la integración HTTP con un proveedor simulado. Para verificar la fidelidad real, graba tu voz y compara una frase nueva generada con la misma frase grabada por ti. La calidad depende de la muestra y del modelo.
