package br.vitor.lumen;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Modo demonstração: um servidor de mentira dentro do próprio app (só em 127.0.0.1) com fotos de exemplo
 * geradas por código. Nada sai do celular: o que o backup "envia" é lido e jogado fora, e o
 * "liberar espaço" nunca apaga nada (/api/verify não confirma nenhum arquivo).
 */
final class DemoServer {
    private static DemoServer inst;

    static synchronized String start(Context c) {
        if (inst == null) {
            try { inst = new DemoServer(c.getApplicationContext()); } catch (Exception e) { return null; }
        }
        return "http://127.0.0.1:" + inst.socket.getLocalPort();
    }

    /** Sair da demonstração: esquece favoritos, lixeira e álbuns de mentira. */
    static synchronized void stop() {
        if (inst == null) return;
        try { inst.socket.close(); } catch (IOException ignored) { }
        inst = null;
    }

    private static final String USER = "Demonstração";
    private final Context ctx;
    private final ServerSocket socket;
    private final ExecutorService pool = Executors.newCachedThreadPool();

    private static final class Media {
        JSONObject detail;
        JSONArray row;
        boolean fav, trashed;
    }

    private static final class Album {
        String name;
        final List<Integer> ids = new ArrayList<>();
    }

    private final Map<Integer, Media> media = new LinkedHashMap<>();
    private final Map<Integer, Album> albums = new LinkedHashMap<>();
    private int nextAlbum = 100;
    private long rev = 1;

    private DemoServer(Context c) throws Exception {
        ctx = c;
        JSONObject lib = new JSONObject(new String(asset("demo/library.json"), StandardCharsets.UTF_8));
        JSONArray ms = lib.getJSONArray("media");
        for (int i = 0; i < ms.length(); i++) {
            JSONObject o = ms.getJSONObject(i);
            Media m = new Media();
            m.row = o.getJSONArray("row");
            m.detail = o.getJSONObject("detail");
            m.fav = m.row.getInt(6) == 1;
            media.put(m.row.getInt(0), m);
        }
        JSONArray as = lib.getJSONArray("albums");
        for (int i = 0; i < as.length(); i++) {
            JSONObject o = as.getJSONObject(i);
            Album a = new Album();
            a.name = o.getString("name");
            addIds(a.ids, o.getJSONArray("ids"));
            albums.put(o.getInt("id"), a);
        }
        socket = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
        pool.execute(() -> {
            while (!socket.isClosed()) {
                try {
                    Socket s = socket.accept();
                    pool.execute(() -> serve(s));
                } catch (IOException ignored) { }
            }
        });
    }

    private byte[] asset(String name) throws IOException {
        return Server.readAll(ctx.getAssets().open(name));
    }

    private static String line(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        int ch;
        while ((ch = in.read()) >= 0 && ch != '\n') if (ch != '\r') b.write(ch);
        return b.toString("UTF-8");
    }

    private void serve(Socket s) {
        try (Socket sock = s) {
            sock.setSoTimeout(30000);
            InputStream in = new BufferedInputStream(sock.getInputStream());
            String[] first = line(in).split(" ");
            if (first.length < 2) return;
            long length = 0;
            String h;
            while (!(h = line(in)).isEmpty()) {
                if (h.toLowerCase(Locale.ROOT).startsWith("content-length:")) length = Long.parseLong(h.substring(15).trim());
            }
            String method = first[0], target = first[1];
            int q = target.indexOf('?');
            String path = q < 0 ? target : target.substring(0, q);
            Map<String, String> query = new LinkedHashMap<>();
            if (q >= 0) for (String kv : target.substring(q + 1).split("&")) {
                int e = kv.indexOf('=');
                if (e > 0) query.put(kv.substring(0, e), URLDecoder.decode(kv.substring(e + 1), "UTF-8"));
            }
            // lê o corpo: guarda só os pequenos (JSON); foto do "backup" é descartada
            ByteArrayOutputStream body = new ByteArrayOutputStream();
            byte[] buf = new byte[65536];
            while (length > 0) {
                int n = in.read(buf, 0, (int) Math.min(buf.length, length));
                if (n < 0) break;
                if (body.size() < 1 << 20) body.write(buf, 0, n);
                length -= n;
            }
            OutputStream out = sock.getOutputStream();
            try {
                if (path.startsWith("/api/")) api(out, method, path.substring(5), query, body.toByteArray());
                else page(out, path);
            } catch (Exception e) {
                send(out, 404, "application/json", "{\"error\":\"não encontrado\"}".getBytes(StandardCharsets.UTF_8), null);
            }
        } catch (Exception ignored) { }
    }

    private static void send(OutputStream out, int status, String type, byte[] body, String extra) throws IOException {
        String head = "HTTP/1.1 " + status + (status == 200 ? " OK" : " Erro") + "\r\nContent-Type: " + type
                + "\r\nContent-Length: " + body.length + "\r\nCache-Control: no-store\r\nConnection: close\r\n"
                + (extra == null ? "" : extra + "\r\n") + "\r\n";
        out.write(head.getBytes(StandardCharsets.UTF_8));
        out.write(body);
        out.flush();
    }

    private static void json(OutputStream out, int status, JSONObject o) throws IOException {
        send(out, status, "application/json; charset=utf-8", o.toString().getBytes(StandardCharsets.UTF_8), null);
    }

    /** As mesmas páginas do servidor (copiadas de server/public na compilação), com o botão de sair. */
    private void page(OutputStream out, String path) throws IOException {
        String f = path.equals("/") ? "index.html" : path.substring(1);
        if (f.contains("..") || f.startsWith("demo/")) throw new IOException("fora");
        byte[] data = asset(f);
        if (f.equals("index.html")) {
            String pill = "<button onclick=\"LumenNative.exitDemo()\" style=\"position:fixed;right:12px;bottom:84px;z-index:9999;"
                    + "border:0;border-radius:18px;padding:9px 14px;background:#ffb547;color:#111;font-weight:700;font-size:13px\">"
                    + "Demonstração · Sair</button></body>";
            data = new String(data, StandardCharsets.UTF_8).replace("</body>", pill).getBytes(StandardCharsets.UTF_8);
        }
        String type = f.endsWith(".html") ? "text/html; charset=utf-8" : f.endsWith(".js") ? "text/javascript; charset=utf-8"
                : f.endsWith(".css") ? "text/css" : f.endsWith(".svg") ? "image/svg+xml" : f.endsWith(".png") ? "image/png"
                : "application/octet-stream";
        send(out, 200, type, data, null);
    }

    private static void addIds(List<Integer> to, JSONArray a) {
        if (a == null) return;
        for (int i = 0; i < a.length(); i++) if (!to.contains(a.optInt(i))) to.add(a.optInt(i));
    }

    private JSONArray row(Media m) throws Exception {
        JSONArray r = new JSONArray(m.row.toString());
        r.put(6, m.fav ? 1 : 0);
        return r;
    }

    private JSONObject user() throws Exception {
        return new JSONObject().put("id", 1).put("name", USER).put("login", "demo").put("admin", false).put("folder", USER);
    }

    private synchronized void api(OutputStream out, String method, String p, Map<String, String> q, byte[] raw) throws Exception {
        String[] seg = p.split("/");
        if (seg.length == 2 && (seg[0].equals("thumb") || seg[0].equals("preview") || seg[0].equals("original"))) {
            int id = Integer.parseInt(seg[1]);
            Media m = media.get(id);
            byte[] data = asset("demo/" + (seg[0].equals("thumb") ? "thumb/" : "img/") + id + ".jpg");
            String dl = "1".equals(q.get("dl")) && m != null
                    ? "Content-Disposition: attachment; filename=\"" + m.detail.getString("name") + "\"" : null;
            send(out, 200, "image/jpeg", data, dl);
            return;
        }
        JSONObject res = new JSONObject();
        if (method.equals("GET")) {
            if (p.equals("auth")) res.put("need", true).put("setup", false).put("ok", true).put("user", user());
            else if (p.equals("media") || p.equals("search")) list(res, p, q);
            else if (seg.length == 2 && seg[0].equals("media")) {
                Media m = media.get(Integer.parseInt(seg[1]));
                res = new JSONObject(m.detail.toString()).put("fav", m.fav);
            } else if (p.equals("albums")) albumList(res);
            else if (p.equals("folders")) {
                JSONObject f = new JSONObject().put("path", USER + "/Exemplos").put("label", "Exemplos");
                int n = 0;
                for (Map.Entry<Integer, Media> e : media.entrySet()) {
                    if (e.getValue().trashed) continue;
                    if (n++ == 0) f.put("cover", (int) e.getKey()).put("latest", e.getValue().row.getLong(1));
                }
                res.put("folders", new JSONArray().put(f.put("count", n)));
            } else if (p.equals("places")) places(res);
            else if (p.equals("smart")) res.put("status", "desligado").put("cats", new JSONArray());
            else if (p.equals("people")) res.put("status", "desligado").put("people", new JSONArray()).put("total", 0).put("done", 0).put("faces", 0);
            else if (p.equals("memories")) res.put("memories", new JSONArray());
            else if (p.equals("dupes")) res.put("groups", new JSONArray()).put("extra", 0).put("waiting", 0);
            else if (p.equals("stats")) stats(res);
            else { json(out, 404, res.put("error", "não encontrado")); return; }
        } else {
            JSONObject b = raw.length > 0 && raw[0] == '{' ? new JSONObject(new String(raw, StandardCharsets.UTF_8)) : new JSONObject();
            List<Integer> ids = new ArrayList<>();
            addIds(ids, b.optJSONArray("ids"));
            res.put("ok", true);
            rev++;
            if (p.equals("backup")) { /* nada é guardado */ }
            else if (p.equals("check")) res.put("have", new JSONArray());
            else if (p.equals("verify")) res.put("safe", new JSONArray()); // nunca libera espaço na demonstração
            else if (p.equals("fav")) { for (int id : ids) if (media.containsKey(id)) media.get(id).fav = b.optBoolean("fav"); }
            else if (p.equals("trash") || p.equals("restore")) { for (int id : ids) if (media.containsKey(id)) media.get(id).trashed = p.equals("trash"); }
            else if (p.equals("purge")) { for (int id : ids) media.remove(id); }
            else if (p.equals("empty-trash")) { media.values().removeIf(m -> m.trashed); }
            else if (p.equals("albums")) {
                Album a = new Album();
                a.name = b.optString("name", "Álbum");
                a.ids.addAll(ids);
                albums.put(++nextAlbum, a);
                res.put("id", nextAlbum);
            } else if (seg.length >= 2 && seg[0].equals("albums")) {
                int id = Integer.parseInt(seg[1]);
                Album a = albums.get(id);
                if (method.equals("DELETE")) albums.remove(id);
                else if (p.endsWith("/add")) { for (int x : ids) if (!a.ids.contains(x)) a.ids.add(x); }
                else if (p.endsWith("/remove")) a.ids.removeAll(ids);
                else if (b.has("name")) a.name = b.getString("name");
            } else {
                json(out, 400, new JSONObject().put("error", "Indisponível na demonstração"));
                return;
            }
        }
        json(out, 200, res);
    }

    private void list(JSONObject res, String p, Map<String, String> q) throws Exception {
        boolean trash = "1".equals(q.get("trash"));
        List<Integer> only = null;
        if (q.containsKey("album")) {
            Album a = albums.get(Integer.parseInt(q.get("album")));
            only = a == null ? new ArrayList<>() : a.ids;
        } else if (q.containsKey("ids")) {
            only = new ArrayList<>();
            for (String s : q.get("ids").split(",")) only.add(Integer.parseInt(s));
        } else if (q.containsKey("person") || q.containsKey("smart")) only = new ArrayList<>();
        String place = q.get("place");
        String[] words = p.equals("search") ? q.getOrDefault("q", "").trim().toLowerCase(Locale.ROOT).split("\\s+") : null;
        JSONArray items = new JSONArray();
        for (Map.Entry<Integer, Media> e : media.entrySet()) {
            Media m = e.getValue();
            if (m.trashed != trash || (only != null && !only.contains(e.getKey()))) continue;
            if (place != null && !place.equals(m.detail.optString("placeKey"))) continue;
            if (words != null) {
                String text = (m.detail.optString("path") + " " + m.detail.optString("place")).toLowerCase(Locale.ROOT);
                boolean all = true;
                for (String w : words) all &= text.contains(w);
                if (!all) continue;
            }
            JSONArray r = row(m);
            if (trash) r.put(System.currentTimeMillis());
            items.put(r);
        }
        res.put("rev", rev).put("items", items);
    }

    private void albumList(JSONObject res) throws Exception {
        JSONArray a = new JSONArray();
        for (Map.Entry<Integer, Album> e : albums.entrySet()) {
            int n = 0;
            Object cover = JSONObject.NULL;
            for (int id : e.getValue().ids) {
                Media m = media.get(id);
                if (m == null || m.trashed) continue;
                if (n++ == 0) cover = id;
            }
            a.put(new JSONObject().put("id", (int) e.getKey()).put("name", e.getValue().name).put("count", n).put("cover", cover));
        }
        res.put("albums", a);
    }

    private void places(JSONObject res) throws Exception {
        Map<String, JSONObject> map = new LinkedHashMap<>();
        int total = 0;
        for (Map.Entry<Integer, Media> e : media.entrySet()) {
            Media m = e.getValue();
            if (m.trashed) continue;
            total++;
            String key = m.detail.getString("placeKey");
            JSONObject o = map.get(key);
            if (o == null) {
                String[] k = key.split("\\|");
                map.put(key, o = new JSONObject().put("key", key).put("label", m.detail.getString("place")).put("cc", k[0]).put("state", k[1])
                        .put("city", k[2]).put("n", 0).put("cover", (int) e.getKey()).put("lat", m.detail.getDouble("lat"))
                        .put("lon", m.detail.getDouble("lon")).put("last", m.row.getLong(1)));
            }
            o.put("n", o.getInt("n") + 1);
        }
        res.put("ready", true).put("total", total).put("places", new JSONArray(map.values()));
    }

    private void stats(JSONObject res) throws Exception {
        int photos = 0, trash = 0;
        long bytes = 0;
        for (Media m : media.values()) {
            if (m.trashed) trash++;
            else { photos++; bytes += m.detail.optLong("size"); }
        }
        res.put("rev", rev).put("arev", 1).put("scanning", false).put("lastScan", System.currentTimeMillis()).put("trashDays", 30)
                .put("disk", new JSONObject().put("free", 64000000000L).put("total", 250000000000L)).put("devices", new JSONArray())
                .put("user", user()).put("photos", photos).put("videos", 0).put("bytes", bytes).put("trash", trash).put("pending", 0).put("failed", 0);
    }
}
