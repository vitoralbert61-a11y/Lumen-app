package br.vitor.lumen;

import android.annotation.SuppressLint;
import android.app.DownloadManager;
import android.app.PendingIntent;
import android.content.ClipData;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.provider.Settings;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.activity.ComponentActivity;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URLDecoder;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class MainActivity extends ComponentActivity {
    private static final String OFFLINE = "file:///android_asset/offline.html";

    private WebView web;
    private Server srv;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newCachedThreadPool();
    private volatile String currentBase;
    private boolean pendingEnable, backupKicked;
    private ActivityResultLauncher<String[]> permLauncher;
    private ActivityResultLauncher<Intent> chooser;
    private ActivityResultLauncher<IntentSenderRequest> deleter;
    private int delCount;
    private long delBytes;
    private ValueCallback<Uri[]> fileCb;
    private View customView;
    private WebChromeClient.CustomViewCallback customCb;
    private ConnectivityManager.NetworkCallback netCb;
    private long pausedAt;

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        srv = Server.get(this);

        permLauncher = registerForActivityResult(new ActivityResultContracts.RequestMultiplePermissions(), this::onPermissions);
        chooser = registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), res -> {
            Uri[] out = null;
            Intent d = res.getData();
            if (res.getResultCode() == RESULT_OK && d != null) {
                ClipData cd = d.getClipData();
                if (cd != null && cd.getItemCount() > 0) {
                    out = new Uri[cd.getItemCount()];
                    for (int i = 0; i < out.length; i++) out[i] = cd.getItemAt(i).getUri();
                } else if (d.getData() != null) out = new Uri[]{d.getData()};
            }
            if (fileCb != null) fileCb.onReceiveValue(out);
            fileCb = null;
        });

        deleter = registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), res -> {
            if (res.getResultCode() == RESULT_OK) {
                Space.freed(this, delCount, delBytes);
                js("window.__lumenFreed && window.__lumenFreed(" + delCount + "," + delBytes + ")");
            } else js("window.__lumenFreed && window.__lumenFreed(0,0)");
            delCount = 0;
            delBytes = 0;
        });

        web = new WebView(this);
        web.setBackgroundColor(0xFF0E1014);
        // Android 15+ desenha atrás das barras do sistema: afasta a página delas e do teclado
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xFF0E1014);
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets i = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setSupportZoom(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT); // usa as miniaturas já baixadas (o servidor manda guardar por 1 ano)
        s.setOffscreenPreRaster(true);            // rolagem mais lisa
        CookieManager.getInstance().setAcceptCookie(true);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                String u = r.getUrl().toString();
                String b = currentBase;
                if (u.startsWith("file:///android_asset/") || (b != null && u.startsWith(b))) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (Exception ignored) { }
                return true;
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                String b = currentBase;
                if (b != null && url != null && url.startsWith(b)) {
                    syncCookie(b);
                    if (!backupKicked && Backup.sp(MainActivity.this).getBoolean("enabled", false)) {
                        backupKicked = true;
                        Backup.runNow(MainActivity.this);
                    }
                }
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame() && !r.getUrl().toString().startsWith("file:")) reconnect();
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (fileCb != null) fileCb.onReceiveValue(null);
                fileCb = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/*", "video/*"});
                i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try { chooser.launch(i); } catch (Exception e) { fileCb = null; cb.onReceiveValue(null); return false; }
                return true;
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback cb) {
                if (customView != null) { cb.onCustomViewHidden(); return; }
                customView = view;
                customCb = cb;
                ((FrameLayout) getWindow().getDecorView()).addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                web.setVisibility(View.GONE);
            }

            @Override
            public void onHideCustomView() {
                if (customView == null) return;
                ((FrameLayout) getWindow().getDecorView()).removeView(customView);
                customView = null;
                web.setVisibility(View.VISIBLE);
                if (customCb != null) customCb.onCustomViewHidden();
                customCb = null;
            }
        });

        web.setDownloadListener((url, ua, disposition, mime, length) -> download(url, disposition, mime));
        web.addJavascriptInterface(new Bridge(), "LumenNative");

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (customView != null) { web.getWebChromeClient().onHideCustomView(); return; }
                if (web == null) { finish(); return; }
                web.evaluateJavascript("window.__lumenBack ? window.__lumenBack() : false", v -> {
                    if (!"true".equals(v)) moveTaskToBack(true);
                });
            }
        });

        // a rede mudou (saiu de casa, ligou o Tailscale...): confere qual endereço responde
        try {
            ConnectivityManager cm = getSystemService(ConnectivityManager.class);
            netCb = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(@NonNull Network network) {
                    srv.reset();
                    main.postDelayed(() -> reconnect(), 1500);
                }
            };
            cm.registerDefaultNetworkCallback(netCb);
        } catch (Exception ignored) { }

        Backup.schedule(this);
        Memories.schedule(this);
        connect(memoryHash(getIntent()));
    }

    /** veio de uma notificação de lembrança: endereço que abre a lembrança na galeria */
    private static String memoryHash(Intent i) {
        String k = i == null ? null : i.getStringExtra(Memories.EXTRA);
        return k == null || k.isEmpty() ? null : "#/lembranca/" + Uri.encode(k);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String h = memoryHash(intent);
        if (h == null) return;
        if (currentBase != null) js("location.hash=" + JSONObject.quote(h));
        else connect(h);
    }

    @Override
    protected void onStart() {
        super.onStart();
        Backup.listener = uploaded -> { if (uploaded) js("window.__lumenUploaded && window.__lumenUploaded()"); };
        if (web != null) { web.onResume(); web.resumeTimers(); }
    }

    @Override
    protected void onStop() {
        Backup.listener = null;
        // app em segundo plano: a página para de consultar o servidor (economiza bateria e dados)
        if (web != null) { web.onPause(); web.pauseTimers(); }
        super.onStop();
    }

    @Override
    protected void onPause() {
        pausedAt = System.currentTimeMillis();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (pausedAt > 0 && System.currentTimeMillis() - pausedAt > 60000) {
            reconnect();
            if (Backup.sp(this).getBoolean("enabled", false)) Backup.runNow(this);
        }
        // liberar espaço automático: confere ao abrir o app (no máximo a cada 6 horas)
        android.content.SharedPreferences p = Backup.sp(this);
        if (p.getBoolean("freeAuto", false) && Space.supported() && System.currentTimeMillis() - p.getLong("freeAutoAt", 0) > 6 * 3600000L) {
            main.postDelayed(() -> { if (!isFinishing()) freeSpace(true); }, 5000);
        }
    }

    // ---------------- liberar espaço ----------------
    /** Procura o que já está no servidor e pede ao Android para apagar do celular.
     *  auto: veio da abertura do app; aí a tela pergunta antes (a não ser que o usuário tenha dado "Gerenciar mídia"). */
    private void freeSpace(boolean auto) {
        io.execute(() -> {
            Space.Found f = Space.scan(this);
            if (f == null) return; // já está procurando
            main.post(() -> {
                if (auto) Backup.sp(this).edit().putLong("freeAutoAt", System.currentTimeMillis()).apply();
                if (f.error != null) { if (!auto) js("window.__lumenFreed && window.__lumenFreed(0,0," + JSONObject.quote(f.error) + ")"); return; }
                if (f.uris.isEmpty()) { if (!auto) js("window.__lumenFreed && window.__lumenFreed(0,0,'nada')"); return; }
                if (auto && !Space.canManage(this)) js("window.__lumenFreeAsk && window.__lumenFreeAsk(" + f.uris.size() + "," + f.bytes + ")");
                else deleteFound(f);
            });
        });
    }

    private void deleteFound(Space.Found f) {
        if (android.os.Build.VERSION.SDK_INT < 30) return;
        try {
            // o Android aceita listas grandes, mas por segurança manda no máximo 2000 por vez
            java.util.List<Uri> list = f.uris.size() > 2000 ? new ArrayList<>(f.uris.subList(0, 2000)) : f.uris;
            delCount = list.size();
            delBytes = list.size() == f.uris.size() ? f.bytes : f.bytes * list.size() / Math.max(1, f.uris.size());
            PendingIntent pi = MediaStore.createDeleteRequest(getContentResolver(), list);
            deleter.launch(new IntentSenderRequest.Builder(pi.getIntentSender()).build());
        } catch (Exception e) {
            js("window.__lumenFreed && window.__lumenFreed(0,0," + JSONObject.quote("Não consegui apagar: " + e.getMessage()) + ")");
        }
    }

    @Override
    protected void onDestroy() {
        if (netCb != null) {
            try { getSystemService(ConnectivityManager.class).unregisterNetworkCallback(netCb); } catch (Exception ignored) { }
        }
        WebView w = web;
        web = null;
        if (w != null) w.destroy();
        super.onDestroy();
    }

    // ---------------- conexão ----------------
    private void js(String code) {
        main.post(() -> { if (web != null) web.evaluateJavascript(code, null); });
    }

    /** Procura o servidor e abre a galeria (mantendo a tela em que estava). */
    private void connect(String hash) {
        if (currentBase == null && web != null) web.loadUrl(OFFLINE + "#conectando");
        io.execute(() -> {
            String b = srv.find();
            main.post(() -> {
                if (web == null) return;
                if (b == null) { currentBase = null; web.loadUrl(OFFLINE); return; }
                if (b.equals(currentBase) && hash == null) return;
                currentBase = b;
                setCookie(b);
                web.loadUrl(b + "/" + (hash == null ? "" : hash));
            });
        });
    }

    /** Confere se o endereço atual ainda responde; se não, troca para o outro. */
    private void reconnect() {
        if (web == null) return;
        io.execute(() -> {
            String before = currentBase;
            if (before != null && srv.ping(before)) return;
            srv.reset();
            String b = srv.find();
            main.post(() -> {
                if (web == null) return;
                if (b == null) { if (currentBase != null) { currentBase = null; web.loadUrl(OFFLINE); } return; }
                if (b.equals(currentBase)) return;
                if (currentBase == null) { connectTo(b, ""); return; }
                web.evaluateJavascript("location.hash", v -> {
                    String h = v == null ? "" : v.replace("\"", "");
                    currentBase = null;
                    connectTo(b, h);
                });
            });
        });
    }

    private void connectTo(String b, String hash) {
        currentBase = b;
        setCookie(b);
        web.loadUrl(b + "/" + (hash == null ? "" : hash));
    }

    /** Leva o login para o outro endereço (casa ↔ Tailscale). */
    private void setCookie(String base) {
        String t = srv.token();
        if (t.isEmpty()) return;
        CookieManager.getInstance().setCookie(base, "lumen=" + t + "; Path=/; Max-Age=315360000");
    }

    private void syncCookie(String base) {
        String ck = CookieManager.getInstance().getCookie(base);
        if (ck == null) return;
        for (String part : ck.split(";")) {
            String p = part.trim();
            if (p.startsWith("lumen=") && p.length() > 6) { srv.setToken(p.substring(6)); return; }
        }
    }

    // ---------------- permissões ----------------
    private void onPermissions(Map<String, Boolean> res) {
        String st = Backup.permission(this);
        Backup.forgetFolders();
        if ("granted".equals(st)) {
            if (pendingEnable) {
                try { Backup.apply(this, new JSONObject().put("enabled", true)); } catch (Exception ignored) { }
            }
        } else {
            Toast.makeText(this, "Toque em Permissões → Fotos e vídeos → Permitir tudo", Toast.LENGTH_LONG).show();
            try {
                startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
            } catch (Exception ignored) { }
        }
        pendingEnable = false;
    }

    // ---------------- baixar e compartilhar ----------------
    private static String fileName(String disposition, String fallback) {
        if (disposition != null) {
            Matcher m = Pattern.compile("filename\\*=UTF-8''([^;]+)", Pattern.CASE_INSENSITIVE).matcher(disposition);
            if (m.find()) {
                try { return URLDecoder.decode(m.group(1), "UTF-8").replaceAll("[\\\\/:*?\"<>|]", "_"); } catch (Exception ignored) { }
            }
            m = Pattern.compile("filename=\"?([^\";]+)\"?", Pattern.CASE_INSENSITIVE).matcher(disposition);
            if (m.find()) return m.group(1).replaceAll("[\\\\/:*?\"<>|]", "_");
        }
        return fallback;
    }

    private void download(String url, String disposition, String mime) {
        try {
            String name = fileName(disposition, "lumen-" + System.currentTimeMillis());
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
            String ck = CookieManager.getInstance().getCookie(url);
            if (ck != null) r.addRequestHeader("Cookie", ck);
            String t = srv.token();
            if (!t.isEmpty()) r.addRequestHeader("Authorization", "Bearer " + t);
            if (mime != null) r.setMimeType(mime);
            r.setTitle(name);
            r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            try { r.setDestinationInExternalPublicDir(Environment.DIRECTORY_PICTURES, "Lumen/" + name); }
            catch (Exception e) { r.setDestinationInExternalFilesDir(this, Environment.DIRECTORY_PICTURES, name); }
            getSystemService(DownloadManager.class).enqueue(r);
            Toast.makeText(this, "Baixando " + name + " (Imagens/Lumen)", Toast.LENGTH_SHORT).show();
        } catch (Exception e) {
            Toast.makeText(this, "Não consegui baixar: " + e.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    private void toast(String s) { main.post(() -> Toast.makeText(this, s, Toast.LENGTH_SHORT).show()); }

    private void share(String json) {
        io.execute(() -> {
            try {
                JSONArray a = new JSONArray(json);
                if (a.length() == 0) return;
                if (a.length() > 30) { toast("Escolha no máximo 30 para compartilhar"); return; }
                toast(a.length() == 1 ? "Preparando…" : "Preparando " + a.length() + " arquivos…");
                File dir = new File(getCacheDir(), "share");
                File[] old = dir.listFiles();
                if (old != null) for (File f : old) //noinspection ResultOfMethodCallIgnored
                    f.delete();
                //noinspection ResultOfMethodCallIgnored
                dir.mkdirs();
                ArrayList<Uri> uris = new ArrayList<>();
                Set<String> types = new HashSet<>();
                for (int i = 0; i < a.length(); i++) {
                    long id = a.getJSONObject(i).getLong("id");
                    HttpURLConnection c = srv.openGet("/api/original/" + id + "?dl=1");
                    if (c.getResponseCode() != 200) { c.disconnect(); throw new Exception("erro " + c.getResponseCode()); }
                    String name = fileName(c.getHeaderField("Content-Disposition"), id + ".jpg");
                    String type = c.getContentType();
                    File f = new File(dir, i + "_" + name);
                    try (InputStream in = c.getInputStream(); OutputStream o = new FileOutputStream(f)) {
                        byte[] buf = new byte[65536];
                        int n;
                        while ((n = in.read(buf)) > 0) o.write(buf, 0, n);
                    }
                    c.disconnect();
                    uris.add(FileProvider.getUriForFile(this, getPackageName() + ".files", f));
                    types.add(type == null || !type.contains("/") ? "*" : type.substring(0, type.indexOf('/')));
                }
                Intent i;
                if (uris.size() == 1) {
                    i = new Intent(Intent.ACTION_SEND);
                    i.putExtra(Intent.EXTRA_STREAM, uris.get(0));
                } else {
                    i = new Intent(Intent.ACTION_SEND_MULTIPLE);
                    i.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
                }
                i.setType(types.size() == 1 ? types.iterator().next() + "/*" : "*/*");
                ClipData cd = ClipData.newRawUri("", uris.get(0));
                for (int k = 1; k < uris.size(); k++) cd.addItem(new ClipData.Item(uris.get(k)));
                i.setClipData(cd);
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                main.post(() -> startActivity(Intent.createChooser(i, "Compartilhar")));
            } catch (Exception e) {
                toast("Não consegui compartilhar: " + e.getMessage());
            }
        });
    }

    private void switchDemo(boolean on) {
        main.post(() -> {
            srv.setDemo(on);
            Backup.schedule(MainActivity.this);
            backupKicked = false;
            currentBase = null;
            connect(null);
        });
    }

    // ---------------- ponte com a tela ----------------
    private class Bridge {
        @JavascriptInterface
        public String getBackupState() { return Backup.stateJson(MainActivity.this); }

        @JavascriptInterface
        public void setBackup(String json) {
            try { Backup.apply(MainActivity.this, new JSONObject(json)); } catch (Exception ignored) { }
        }

        @JavascriptInterface
        public void requestPermission() {
            main.post(() -> {
                pendingEnable = true;
                permLauncher.launch(Backup.permissionsToAsk());
            });
        }

        @JavascriptInterface
        public void backupNow() { Backup.runNow(MainActivity.this); }

        @JavascriptInterface
        public String getConfig() { return srv.configJson().toString(); }

        @JavascriptInterface
        public void setConfig(String json) {
            try {
                JSONObject o = new JSONObject(json);
                srv.setConfig(o.optString("home"), o.optString("remote"));
            } catch (Exception ignored) { }
            main.post(() -> reconnect());
        }

        @JavascriptInterface
        public void setToken(String t) {
            srv.setToken(t);
            String b = currentBase;
            if (b != null) main.post(() -> setCookie(b));
        }

        @JavascriptInterface
        public void share(String json) { MainActivity.this.share(json); }

        @JavascriptInterface
        public String version() {
            try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return ""; }
        }

        /** mostra agora a lembrança que seria avisada (para conferir as notificações) */
        @JavascriptInterface
        public void memTest() {
            io.execute(() -> {
                String t = null;
                try { t = Memories.check(MainActivity.this, true); } catch (Exception ignored) { }
                if (t == null) toast("Nenhuma lembrança nova para avisar agora");
            });
        }

        /** confere quanto dá para liberar (o resultado aparece em getBackupState) */
        @JavascriptInterface
        public void freeScan() { io.execute(() -> Space.scan(MainActivity.this)); }

        /** confere de novo e apaga do celular o que já está guardado (o Android pede confirmação) */
        @JavascriptInterface
        public void freeNow() { main.post(() -> freeSpace(false)); }

        /** Android 12+: tela do sistema para deixar o Lumen apagar sem perguntar toda vez */
        @JavascriptInterface
        public void openManageMedia() {
            if (android.os.Build.VERSION.SDK_INT < 31) return;
            main.post(() -> {
                try {
                    startActivity(new Intent(Settings.ACTION_REQUEST_MANAGE_MEDIA, Uri.parse("package:" + getPackageName())));
                } catch (Exception e) { toast("Abra Configurações → Apps → Lumen → Gerenciar mídia"); }
            });
        }

        /** "Experimentar sem servidor": fotos de exemplo, nada sai do celular */
        @JavascriptInterface
        public void startDemo() { switchDemo(true); }

        @JavascriptInterface
        public void exitDemo() { switchDemo(false); }

        @JavascriptInterface
        public void retry() {
            main.post(() -> { srv.reset(); currentBase = null; connect(null); });
        }
    }
}
