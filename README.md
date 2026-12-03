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

1. Consigue una clave del servicio [Fish Audio](https://fish.audio/) y configura `FISH_AUDIO_API_KEY` en `.env`. Reinicia el servidor. La clave permanece en el servidor. La app usa el modelo gratuito de la API, sujeto a las condiciones de Fish Audio.
2. Si el servidor debe escuchar fuera de localhost, configura `HOST=0.0.0.0`, `APP_PASSWORD` con al menos 16 caracteres y ponlo detrás de HTTPS. Usa el usuario `eco` y esa contraseña cuando el navegador los pida. Conserva en privado el servicio y sus credenciales.
3. Graba o sube entre 3 y 30 segundos de voz clara (hasta 12 MB). Escribe la transcripción exacta, escribe la frase nueva y confirma tu autorización. Con 10 a 30 segundos de voz clara suele mejorar el resultado.

El servidor valida y convierte la muestra a WAV mono, luego la envía con los textos al modelo `s2.1-pro-free` mediante la [API de síntesis de Fish Audio](https://docs.fish.audio/api-reference/endpoint/openapi-v1/text-to-speech). Usa una referencia por solicitud y devuelve un MP3. El servidor procesa los archivos en memoria y no crea un perfil de voz persistente. La app conserva la muestra y el último resultado en la pestaña. El botón de eliminación libera la copia de la app, mientras que las descargas se gestionan desde el dispositivo. Revisa las condiciones de Fish Audio para conocer el tratamiento de los datos recibidos por el proveedor.

## Pruebas

```sh
npm test
```

Las pruebas ejecutan FFmpeg y verifican la integración HTTP con un proveedor simulado. Para verificar la fidelidad real, graba tu voz y compara una frase nueva generada con la misma frase grabada por ti. La calidad depende de la muestra y del modelo.

## APK para Android

El APK incluye la interfaz de Eco Estudio y funciona en Android 11 o posterior. Para generar audio, abre **Servidor de voz**, indica la URL HTTPS directa del servidor Node de Eco Estudio, escribe la contraseña del estudio y pulsa **Conectar**. La URL se recuerda en el dispositivo. La contraseña se mantiene en memoria mientras la app está abierta. El servidor debe tener configurada la clave de Fish Audio. Un enlace de vista previa de Codex requiere una sesión de Codex y no sirve como URL directa para el APK.

Para compilar un APK firmado para pruebas, instala la plataforma Android 35 y Build Tools 35.0.0 en el SDK de Android. Con el JDK y `zip` instalados, ejecuta:

```sh
export ANDROID_HOME=/ruta/al/sdk
./android/build-apk.sh
```

Si compilas para una vista previa privada de Codex, pasa la URL pública de la vista previa en `ECO_PREVIEW_URL`. El APK mostrará un botón para abrir el navegador e iniciar sesión allí.

El resultado se guarda en `android/out/Eco-Estudio.apk`. Mantén el archivo `android/out/debug.keystore` si quieres instalar futuras compilaciones de prueba como actualizaciones. Para distribución pública se necesita una clave de firma de publicación.
