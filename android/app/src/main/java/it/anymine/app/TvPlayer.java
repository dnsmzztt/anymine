package it.anymine.app;

import android.annotation.SuppressLint;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Handler;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.util.Arrays;
import java.util.HashSet;

// La TV mantiene il focus sulla pagina locale per tutti i tasti del telecomando.
// La superficie della fonte è separata e non ha interfacce Java esposte.
final class TvPlayer {
    final String ticket;
    private WebView view;
    private String target, wrapper, episode, media;
    private boolean ready, direct;
    private long last;
    private float left, top, right, bottom;

    private final FrameLayout root;
    private final WebView web;
    private final Handler handler;
    private boolean closed, paused;

    TvPlayer(String ticket, FrameLayout root, WebView web, Handler handler) {
        this.ticket = ticket;
        this.root = root;
        this.web = web;
        this.handler = handler;
    }

    void start() { request("session", null); }

    void pause() {
        paused = true;
        if (view == null) return;
        control("pause", 0, 0, 0);
        view.setKeepScreenOn(false);
        WebViewCompat.setAudioMuted(view, true);
        view.onPause();
    }

    void resume() {
        paused = false;
        last = android.os.SystemClock.elapsedRealtime();
        if (view == null) return;
        view.onResume();
        WebViewCompat.setAudioMuted(view, !ready);
    }

    void close() {
        closed = true;
        if (view == null) return;
        root.removeView(view);
        view.destroy();
        view = null;
    }

    private boolean current() { return !closed; }

    private void request(String action, String url) {
        new Thread(() -> {
            JSONObject result = null;
            HttpURLConnection connection = null;
            try {
                byte[] data = new JSONObject().put("ticket", ticket).put("url", url).toString().getBytes("UTF-8");
                connection = NodeRuntime.current().open("/api/tv-viewer/" + action);
                connection.setInstanceFollowRedirects(false);
                connection.setRequestMethod("POST");
                connection.setRequestProperty("Content-Type", "application/json");
                connection.setDoOutput(true);
                connection.setFixedLengthStreamingMode(data.length);
                try (OutputStream stream = connection.getOutputStream()) { stream.write(data); }
                if (connection.getResponseCode() == 200) {
                    try (InputStream stream = connection.getInputStream();
                         ByteArrayOutputStream body = new ByteArrayOutputStream()) {
                        byte[] buffer = new byte[4096];
                        int n;
                        while ((n = stream.read(buffer)) != -1) {
                            body.write(buffer, 0, n);
                            if (body.size() > 98304) throw new IOException("Scheda troppo grande");
                        }
                        result = new JSONObject(body.toString("UTF-8"));
                    }
                }
            } catch (Exception ignored) {
                // La scheda è stata chiusa, è scaduta o il flusso non è pubblico.
            } finally {
                if (connection != null) connection.disconnect();
            }
            JSONObject response = result;
            handler.post(() -> {
                if (!current()) return;
                if (action.equals("declare")) {
                    if (response == null) control("fallback", 0, 0, 0);
                    else notifyPage(response.toString());
                    return;
                }
                try {
                    if (response == null || !WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
                            || !WebViewFeature.isFeatureSupported(WebViewFeature.MUTE_AUDIO)) {
                        fail();
                        return;
                    }
                    open(response);
                } catch (Exception | LinkageError error) { fail(); }
            });
        }, "anymine-video").start();
    }

    private boolean frame(Uri uri) {
        if (uri == null || uri.getFragment() != null || !"https".equals(uri.getScheme()) || !uri.isHierarchical()) return false;
        String address = uri.getScheme() + "://" + uri.getEncodedAuthority() + uri.getEncodedPath();
        if (address.equals(media)) return true;
        if (!address.equals(wrapper)) return false;
        if (episode == null) return uri.getEncodedQuery() == null;
        return uri.getQueryParameters("episode_id").size() == 1 && episode.equals(uri.getQueryParameter("episode_id"))
            && uri.getQueryParameters("next_episode").size() <= 1
            && (uri.getQueryParameter("next_episode") == null || uri.getQueryParameter("next_episode").matches("[01]"))
            && Arrays.asList("episode_id", "next_episode").containsAll(uri.getQueryParameterNames());
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void open(JSONObject config) throws Exception {
        target = config.getString("target");
        String origin = config.getString("origin");
        if (!origin.matches("https://(?:www\\.)?streamingcommunityz?\\.[a-z]{2,24}")
                || !target.startsWith(origin + "/it/watch/") || !target.substring(origin.length())
                .matches("/it/watch/[1-9][0-9]{0,14}(?:\\?e=[1-9][0-9]{0,14})?")) {
            fail();
            return;
        }
        Uri page = Uri.parse(target);
        episode = page.getQueryParameter("e");
        wrapper = origin + page.getPath().replace("/watch/", "/iframe/");
        media = "https://vixcloud.cc/embed/" + config.getLong("mediaId");
        view = new WebView(root.getContext());
        view.setAlpha(0f);
        view.setBackgroundColor(Color.BLACK);
        // Questa WebView è separata dal player Anime: anche qui Android
        // ingrandirebbe l'icona di riproduzione fino al primo fotogramma.
        view.setWebChromeClient(new WebChromeClient() {
            @Override
            public Bitmap getDefaultVideoPoster() {
                return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
            }

            // Come senza WebChromeClient, la fonte non può aprire finestre di dialogo.
            @Override
            public boolean onJsAlert(WebView w, String url, String message, JsResult result) {
                result.confirm();
                return true;
            }
            @Override
            public boolean onJsConfirm(WebView w, String url, String message, JsResult result) {
                result.cancel();
                return true;
            }
            @Override
            public boolean onJsPrompt(WebView w, String url, String message, String initial, JsPromptResult result) {
                result.cancel();
                return true;
            }
            @Override
            public boolean onJsBeforeUnload(WebView w, String url, String message, JsResult result) {
                result.confirm();
                return true;
            }
        });
        view.setFocusable(false);
        view.setOnTouchListener((v, event) -> true);
        view.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        settings.setSupportMultipleWindows(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptThirdPartyCookies(view, false);
        view.setDownloadListener((address, userAgent, disposition, mime, size) -> {});
        view.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest request) {
                Uri uri = request.getUrl();
                return request.isForMainFrame() ? !target.equals(uri.toString()) : !frame(uri);
            }
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView w, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String dest = request.getRequestHeaders().get("Sec-Fetch-Dest");
                if (!"https".equals(uri.getScheme()) || "localhost".equals(uri.getHost()) ||
                        (request.isForMainFrame() && !target.equals(uri.toString())) ||
                        (("iframe".equals(dest) || "frame".equals(dest)) && !frame(uri))) {
                    return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", null, null);
                }
                return null;
            }
            @Override
            public void onPageStarted(WebView w, String address, Bitmap icon) {
                if (!target.equals(address)) fail();
            }
            @Override
            public void onReceivedError(WebView w, WebResourceRequest request, android.webkit.WebResourceError error) {
                if (request.isForMainFrame()) fail();
            }
        });
        WebViewCompat.setAudioMuted(view, true);
        WebViewCompat.addDocumentStartJavaScript(view, config.getString("script"),
            new HashSet<>(Arrays.asList(origin, "https://vixcloud.cc")));
        root.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.requestFocus();
        last = android.os.SystemClock.elapsedRealtime();
        view.loadUrl(target);
        handler.postDelayed(this::poll, 300);
    }

    private void notifyPage(String data) {
        if (current()) web.evaluateJavascript("window.__anymineTvState && window.__anymineTvState('" +
            ticket + "'," + JSONObject.quote(data) + ")", null);
    }

    void clip(float left, float top, float right, float bottom) {
        if (!(left >= 0 && top >= 0 && right <= 1 && bottom <= 1 && right >= left && bottom >= top)) return;
        this.left = left;
        this.top = top;
        this.right = right;
        this.bottom = bottom;
        clip();
    }

    private void clip() {
        if (view == null) return;
        int width = root.getWidth(), height = root.getHeight();
        view.setClipBounds(new android.graphics.Rect(Math.round(left * width), Math.round(top * height),
            Math.round(right * width), Math.round(bottom * height)));
        view.setAlpha(ready && !direct && right > left && bottom > top ? 1f : 0f);
    }

    private void poll() {
        if (!current() || direct || view == null) return;
        if (paused) { handler.postDelayed(this::poll, 600); return; }
        view.evaluateJavascript("window.__anymineVideo && window.__anymineVideo({action:'state'})", result -> {
            if (!current() || direct) return;
            long now = android.os.SystemClock.elapsedRealtime();
            if (now - last > 20000) { fail(); return; }
            if (result != null && result.length() <= 4096 && result.startsWith("{")) {
                try {
                    JSONObject data = new JSONObject(result);
                    if (data.optBoolean("error")) { fail(); return; }
                    if (data.has("direct")) {
                        direct = true;
                        request("declare", data.getString("direct"));
                        return;
                    }
                    double duration = data.getDouble("duration"), position = data.getDouble("position");
                    if (!(duration >= 60 && duration <= 86400 && position >= 0 && position <= duration)) {
                        fail();
                        return;
                    }
                    last = now;
                    view.setKeepScreenOn(!paused && !data.optBoolean("paused") && !data.optBoolean("completed"));
                    if (!ready) {
                        ready = true;
                        clip();
                        WebViewCompat.setAudioMuted(view, paused);
                    }
                    JSONObject state = new JSONObject().put("duration", duration).put("position", position)
                        .put("volume", data.getDouble("volume")).put("muted", data.optBoolean("muted"))
                        .put("completed", data.optBoolean("completed")).put("paused", data.optBoolean("paused"))
                        .put("seeking", data.optBoolean("seeking"));
                    notifyPage(state.toString());
                } catch (Exception error) { fail(); return; }
            } else if (ready && now - last > 1500) {
                ready = false;
                clip();
                WebViewCompat.setAudioMuted(view, true);
            }
            handler.postDelayed(this::poll, ready ? 350 : 200);
        });
    }

    void control(String action, double value, double position, double duration) {
        if (view == null || !current() || action == null ||
                !action.matches("play|pause|toggle|mute|volume|seek|speed|fallback") ||
                !Double.isFinite(value) || !Double.isFinite(position) || !Double.isFinite(duration)) return;
        view.evaluateJavascript("window.__anymineVideo && window.__anymineVideo({action:'" + action +
            "',value:" + value + ",position:" + position + ",duration:" + duration + "})", null);
        if (direct && "fallback".equals(action)) {
            direct = false;
            last = android.os.SystemClock.elapsedRealtime();
            handler.postDelayed(this::poll, 250);
        }
    }

    private void fail() {
        if (!current()) return;
        notifyPage("{\"error\":true}");
        close();
    }
}
