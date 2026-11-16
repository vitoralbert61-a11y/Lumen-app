package br.vitor.lumen;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * Endereços do servidor Lumen (casa e Tailscale), escolha automática do que responde,
 * o login (token) e as chamadas HTTP.
 */
public final class Server {
    public static final String DEFAULT_HOME = "http://192.168.0.249:4700";
    public static final int PORT = 4700;

    private static Server inst;

    public static synchronized Server get(Context c) {
        if (inst == null) inst = new Server(c.getApplicationContext());
        return inst;
    }

    private final SharedPreferences sp;
    private volatile String active;
    private volatile long activeAt;

    private Server(Context c) {
        sp = c.getSharedPreferences("lumen", Context.MODE_PRIVATE);
    }

    public String home() { return sp.getString("home", DEFAULT_HOME); }
    public String remote() { return sp.getString("remote", ""); }
    public String token() { return sp.getString("token", ""); }
    public String activeOrEmpty() { String a = active; return a == null ? "" : a; }

    public void setToken(String t) { sp.edit().putString("token", t == null ? "" : t).apply(); }

    public void setConfig(String home, String remote) {
        sp.edit().putString("home", clean(home)).putString("remote", clean(remote)).apply();
        reset();
    }

    /** Aceita "192.168.0.249", "192.168.0.249:4700" ou "http://..." */
    static String clean(String u) {
        u = u == null ? "" : u.trim();
        if (u.isEmpty()) return u;
        if (!u.startsWith("http://") && !u.startsWith("https://")) u = "http://" + u;
        while (u.endsWith("/")) u = u.substring(0, u.length() - 1);
        try {
            Uri p = Uri.parse(u);
            if (p.getPort() == -1 && "http".equals(p.getScheme()) && (p.getPath() == null || p.getPath().isEmpty())) u = u + ":" + PORT;
        } catch (Exception ignored) { }
        return u;
    }

    public List<String> candidates() {
        List<String> l = new ArrayList<>();
        String h = home(), r = remote();
        if (!h.isEmpty()) l.add(h);
        if (!r.isEmpty() && !r.equals(h)) l.add(r);
        return l;
    }

    /** Endereço que responde agora (casa → Tailscale), ou null se nenhum responder. */
    public synchronized String find() {
        long now = System.currentTimeMillis();
        if (active != null && now - activeAt < 30000) return active;
        if (active != null && ping(active)) { activeAt = now; return active; }
        active = null;
        for (String b : candidates()) {
            if (ping(b)) { active = b; activeAt = System.currentTimeMillis(); return b; }
        }
        return null;
    }

    /** Esquece o endereço escolhido (a rede mudou). */
    public synchronized void reset() { active = null; activeAt = 0; }

    private synchronized void forget(String b) {
        if (b != null && b.equals(active)) active = null;
    }

    public boolean ping(String b) {
        try {
            HttpURLConnection c = open(b + "/api/auth", "GET", 2500, 4000);
            int code = c.getResponseCode();
            c.disconnect();
            return code > 0;
        } catch (IOException e) {
            return false;
        }
    }

    HttpURLConnection open(String url, String method, int connectMs, int readMs) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setRequestMethod(method);
        c.setConnectTimeout(connectMs);
        c.setReadTimeout(readMs);
        c.setInstanceFollowRedirects(true);
        c.setUseCaches(false);
        String t = token();
        if (!t.isEmpty()) {
            c.setRequestProperty("Authorization", "Bearer " + t);
            c.setRequestProperty("Cookie", "lumen=" + t);
        }
        return c;
    }

    private String baseOrThrow() throws IOException {
        String b = find();
        if (b == null) throw new IOException("Servidor não encontrado (nem em casa nem pelo Tailscale)");
        return b;
    }

    public static final class Resp {
        public int status;
        public byte[] body;
        public String text() { return new String(body, StandardCharsets.UTF_8); }
    }

    /** Requisição com corpo pequeno (JSON). */
    public Resp request(String method, String path, byte[] body) throws IOException {
        IOException last = null;
        for (int attempt = 0; attempt < 2; attempt++) {
            String b = baseOrThrow();
            try {
                HttpURLConnection c = open(b + path, method, 5000, 30000);
                if (body != null) {
                    c.setDoOutput(true);
                    c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                    c.setFixedLengthStreamingMode(body.length);
                    try (OutputStream o = c.getOutputStream()) { o.write(body); }
                }
                Resp r = new Resp();
                r.status = c.getResponseCode();
                InputStream in = r.status >= 400 ? c.getErrorStream() : c.getInputStream();
                r.body = in == null ? new byte[0] : readAll(in);
                c.disconnect();
                return r;
            } catch (IOException e) {
                last = e;
                forget(b);
            }
        }
        throw last;
    }

    /** GET de algo grande (foto original para compartilhar). */
    public HttpURLConnection openGet(String path) throws IOException {
        HttpURLConnection c = open(baseOrThrow() + path, "GET", 5000, 60000);
        c.connect();
        return c;
    }

    /** PUT em modo streaming (envio de uma foto do backup). */
    public HttpURLConnection openPut(String path, long length) throws IOException {
        HttpURLConnection c = open(baseOrThrow() + path, "PUT", 6000, 180000);
        c.setDoOutput(true);
        c.setFixedLengthStreamingMode(length);
        return c;
    }

    public JSONObject configJson() {
        JSONObject o = new JSONObject();
        try {
            o.put("home", home());
            o.put("remote", remote());
            o.put("active", activeOrEmpty());
        } catch (Exception ignored) { }
        return o;
    }

    static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
        in.close();
        return bo.toByteArray();
    }
}
