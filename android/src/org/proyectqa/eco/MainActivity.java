package org.proyectqa.eco;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Map;

public final class MainActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final int OPEN_SAMPLE = 1;
    private static final int RECORD_AUDIO = 2;
    private static final int SAVE_AUDIO = 3;
    private static final int MAX_AUDIO = 8 * 1024 * 1024;

    private WebView webView;
    private ValueCallback<Uri[]> samplePicker;
    private PermissionRequest microphoneRequest;
    private byte[] pendingAudio;
    private Uri previewUri;

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(16, 24, 25));
        getWindow().setNavigationBarColor(Color.rgb(16, 24, 25));
        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(16, 24, 25));
        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setDomStorageEnabled(true);
        webView.getSettings().setAllowFileAccess(false);
        webView.getSettings().setAllowContentAccess(false);
        previewUri = loadPreviewUri();
        webView.addJavascriptInterface(new StudioBridge(), "EcoAndroid");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !(ORIGIN.equals(originOf(request.getUrl())) && "/".equals(request.getUrl().getPath()));
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!ORIGIN.equals(originOf(url))) return null;

                String path = url.getPath();
                String asset;
                String type;
                if ("/".equals(path)) {
                    asset = "index.html";
                    type = "text/html";
                } else if ("/app.js".equals(path) || "/android.js".equals(path)) {
                    asset = path.substring(1);
                    type = "text/javascript";
                } else if ("/style.css".equals(path)) {
                    asset = "style.css";
                    type = "text/css";
                } else if ("/icon-192.png".equals(path) || "/icon-512.png".equals(path)) {
                    asset = path.substring(1);
                    type = "image/png";
                } else if ("/manifest.webmanifest".equals(path)) {
                    asset = "manifest.webmanifest";
                    type = "application/manifest+json";
                } else {
                    return missingAsset();
                }

                try {
                    Map<String, String> headers = Map.of(
                        "Content-Security-Policy", "default-src 'self'; connect-src https:; media-src 'self' blob:; frame-src 'none'; base-uri 'none'; form-action 'none'",
                        "X-Content-Type-Options", "nosniff",
                        "Referrer-Policy", "no-referrer"
                    );
                    return new WebResourceResponse(type, "UTF-8", 200, "OK", headers, getAssets().open(asset));
                } catch (IOException error) {
                    return missingAsset();
                }
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                if (!ORIGIN.equals(originOf(request.getOrigin())) || !asksForAudio(request)) {
                    request.deny();
                } else if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    grantAudio(request);
                } else if (microphoneRequest == null) {
                    microphoneRequest = request;
                    requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, RECORD_AUDIO);
                } else {
                    request.deny();
                }
            }

            @Override
            public void onPermissionRequestCanceled(PermissionRequest request) {
                if (request == microphoneRequest) microphoneRequest = null;
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (samplePicker != null) samplePicker.onReceiveValue(null);
                samplePicker = callback;
                Intent open = new Intent(Intent.ACTION_GET_CONTENT);
                open.addCategory(Intent.CATEGORY_OPENABLE);
                open.setType("audio/*");
                try {
                    startActivityForResult(open, OPEN_SAMPLE);
                } catch (ActivityNotFoundException error) {
                    samplePicker = null;
                    callback.onReceiveValue(null);
                }
                return true;
            }
        });
        setContentView(webView);
        webView.loadUrl(ORIGIN + "/");
    }

    private Uri loadPreviewUri() {
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(
                getAssets().open("preview-url.txt"), StandardCharsets.UTF_8))) {
            String address = reader.readLine();
            if (address != null && address.matches("https://[a-zA-Z0-9.-]+/?")) {
                return Uri.parse(address);
            }
        } catch (IOException ignored) {
            // Builds without a preview still support a direct server connection.
        }
        return null;
    }

    private static String originOf(Uri uri) {
        return uri.getScheme() + "://" + uri.getEncodedAuthority();
    }

    private static WebResourceResponse missingAsset() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", Map.of(), new ByteArrayInputStream(new byte[0]));
    }

    private static boolean asksForAudio(PermissionRequest request) {
        for (String resource : request.getResources()) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) return true;
        }
        return false;
    }

    private static void grantAudio(PermissionRequest request) {
        request.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code != RECORD_AUDIO || microphoneRequest == null) return;
        PermissionRequest request = microphoneRequest;
        microphoneRequest = null;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) grantAudio(request);
        else request.deny();
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == OPEN_SAMPLE && samplePicker != null) {
            ValueCallback<Uri[]> callback = samplePicker;
            samplePicker = null;
            callback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
        }

        if (request == SAVE_AUDIO) {
            byte[] audio = pendingAudio;
            pendingAudio = null;
            if (result != RESULT_OK || data == null || data.getData() == null || audio == null) return;

            Uri destination = data.getData();
            new Thread(() -> saveAudio(destination, audio)).start();
        }
    }

    private void saveAudio(Uri uri, byte[] audio) {
        try (OutputStream output = getContentResolver().openOutputStream(uri, "w")) {
            if (output == null) throw new IOException();
            output.write(audio);
        } catch (IOException | SecurityException error) {
            runOnUiThread(() -> notifyUser("No se pudo guardar el MP3."));
            return;
        }
        runOnUiThread(() -> notifyUser("MP3 guardado."));
    }

    private void notifyUser(String message) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
    }

    private final class StudioBridge {
        @JavascriptInterface
        public boolean hasPreview() {
            return previewUri != null;
        }

        @JavascriptInterface
        public void openPreview() {
            if (previewUri == null) return;
            runOnUiThread(() -> {
                try {
                    Intent browser = new Intent(Intent.ACTION_VIEW, previewUri);
                    browser.addCategory(Intent.CATEGORY_BROWSABLE);
                    startActivity(browser);
                } catch (ActivityNotFoundException error) {
                    notifyUser("No se encontró un navegador para abrir el estudio.");
                }
            });
        }

        @JavascriptInterface
        public void saveMp3(String base64) {
            if (base64 == null || base64.length() > ((MAX_AUDIO + 2) / 3) * 4) return;
            byte[] audio;
            try {
                audio = Base64.decode(base64, Base64.DEFAULT);
            } catch (IllegalArgumentException error) {
                return;
            }
            if (audio.length == 0 || audio.length > MAX_AUDIO) return;
            runOnUiThread(() -> {
                if (pendingAudio != null) return;
                pendingAudio = audio;
                Intent save = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                save.addCategory(Intent.CATEGORY_OPENABLE);
                save.setType("audio/mpeg");
                save.putExtra(Intent.EXTRA_TITLE, "eco-estudio.mp3");
                try {
                    startActivityForResult(save, SAVE_AUDIO);
                } catch (ActivityNotFoundException error) {
                    pendingAudio = null;
                    notifyUser("No hay una aplicación disponible para guardar el MP3.");
                }
            });
        }
    }
}
