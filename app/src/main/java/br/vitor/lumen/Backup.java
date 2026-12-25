package br.vitor.lumen;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.database.Cursor;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.provider.MediaStore;
import android.provider.Settings;

import androidx.core.content.ContextCompat;
import androidx.work.Constraints;
import androidx.work.Data;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.ForegroundInfo;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.OutOfQuotaPolicy;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/** Backup automático das fotos e vídeos do celular para o Lumen. */
public final class Backup {
    static final String CHANNEL = "backup";
    static final int NOTIF_ID = 4700;
    private static final AtomicBoolean RUNNING = new AtomicBoolean();
    private static final AtomicBoolean AGAIN = new AtomicBoolean();

    public interface Listener { void changed(boolean uploadedSomething); }
    static volatile Listener listener;

    private Backup() { }

    static SharedPreferences sp(Context c) { return c.getSharedPreferences("lumen", Context.MODE_PRIVATE); }

    // ---------------- permissões ----------------
    static String[] permissionsToAsk() {
        List<String> l = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= 33) {
            l.add(Manifest.permission.READ_MEDIA_IMAGES);
            l.add(Manifest.permission.READ_MEDIA_VIDEO);
            l.add(Manifest.permission.POST_NOTIFICATIONS);
        } else {
            l.add(Manifest.permission.READ_EXTERNAL_STORAGE);
        }
        if (Build.VERSION.SDK_INT >= 29) l.add(Manifest.permission.ACCESS_MEDIA_LOCATION);
        return l.toArray(new String[0]);
    }

    private static boolean has(Context c, String p) {
        return ContextCompat.checkSelfPermission(c, p) == PackageManager.PERMISSION_GRANTED;
    }

    /** "granted", "partial" (Android 14: só algumas fotos) ou "denied" */
    static String permission(Context c) {
        if (Build.VERSION.SDK_INT >= 33) {
            if (has(c, Manifest.permission.READ_MEDIA_IMAGES)) return "granted";
            if (Build.VERSION.SDK_INT >= 34 && has(c, Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED)) return "partial";
            return "denied";
        }
        return has(c, Manifest.permission.READ_EXTERNAL_STORAGE) ? "granted" : "denied";
    }

    private static boolean canReadVideos(Context c) {
        return Build.VERSION.SDK_INT < 33 || has(c, Manifest.permission.READ_MEDIA_VIDEO);
    }

    // ---------------- pastas do celular ----------------
    static final class Folder {
        String id, name, path;
        int count;
    }

    private static List<Folder> cachedFolders;
    private static long cachedAt;

    static synchronized List<Folder> folders(Context c) {
        if (cachedFolders != null && System.currentTimeMillis() - cachedAt < 20000) return cachedFolders;
        Map<String, Folder> map = new LinkedHashMap<>();
        if (!"denied".equals(permission(c))) {
            Uri files = MediaStore.Files.getContentUri("external");
            List<String> cols = new ArrayList<>();
            cols.add(MediaStore.MediaColumns.BUCKET_ID);
            cols.add(MediaStore.MediaColumns.BUCKET_DISPLAY_NAME);
            if (Build.VERSION.SDK_INT >= 29) cols.add(MediaStore.MediaColumns.RELATIVE_PATH);
            String sel = MediaStore.Files.FileColumns.MEDIA_TYPE + " IN (" + MediaStore.Files.FileColumns.MEDIA_TYPE_IMAGE + "," + MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO + ")";
            try (Cursor cur = c.getContentResolver().query(files, cols.toArray(new String[0]), sel, null, MediaStore.MediaColumns.DATE_ADDED + " DESC")) {
                if (cur != null) {
                    while (cur.moveToNext()) {
                        String id = cur.getString(0);
                        if (id == null) continue;
                        Folder f = map.get(id);
                        if (f == null) {
                            f = new Folder();
                            f.id = id;
                            f.name = cur.getString(1) == null ? "Sem nome" : cur.getString(1);
                            f.path = cur.getColumnCount() > 2 && cur.getString(2) != null ? cur.getString(2) : "";
                            map.put(id, f);
                        }
                        f.count++;
                    }
                }
            } catch (Exception ignored) { }
        }
        List<Folder> l = new ArrayList<>(map.values());
        // câmera primeiro, depois por quantidade
        l.sort((a, b) -> {
            int ca = isCamera(a) ? 0 : 1, cb = isCamera(b) ? 0 : 1;
            return ca != cb ? ca - cb : b.count - a.count;
        });
        cachedFolders = l;
        cachedAt = System.currentTimeMillis();
        return l;
    }

    static synchronized void forgetFolders() { cachedFolders = null; }

    private static boolean isCamera(Folder f) {
        String p = f.path == null ? "" : f.path.toLowerCase();
        String n = f.name == null ? "" : f.name.toLowerCase();
        return p.startsWith("dcim/") || n.equals("camera") || n.equals("câmera");
    }

    /** Pastas escolhidas; na primeira vez, as da câmera (DCIM). */
    static Set<String> selected(Context c) {
        Set<String> s = sp(c).getStringSet("folders", null);
        if (s != null) return new HashSet<>(s);
        Set<String> d = new HashSet<>();
        for (Folder f : folders(c)) if (isCamera(f)) d.add(f.id);
        return d;
    }

    // ---------------- estado para a tela ----------------
    static String stateJson(Context c) {
        SharedPreferences p = sp(c);
        JSONObject o = new JSONObject();
        try {
            o.put("enabled", p.getBoolean("enabled", false));
            o.put("wifiOnly", p.getBoolean("wifiOnly", true));
            o.put("charging", p.getBoolean("charging", false));
            o.put("videos", p.getBoolean("videos", true));
            o.put("permission", permission(c));
            o.put("device", deviceName(c));
            JSONArray fs = new JSONArray();
            Set<String> sel = selected(c);
            for (Folder f : folders(c)) {
                JSONObject j = new JSONObject();
                j.put("id", f.id);
                j.put("name", f.name);
                j.put("count", f.count);
                j.put("on", sel.contains(f.id));
                fs.put(j);
            }
            o.put("folders", fs);
            JSONObject st = new JSONObject();
            st.put("running", RUNNING.get());
            st.put("done", p.getInt("st_done", 0));
            st.put("total", p.getInt("st_total", 0));
            st.put("current", p.getString("st_current", ""));
            st.put("lastRun", p.getLong("st_last", 0));
            st.put("error", p.getString("st_error", ""));
            st.put("pending", p.getInt("st_pending", 0));
            st.put("uploaded", Store.get(c).count());
            o.put("status", st);
        } catch (Exception ignored) { }
        Space.put(o, c);
        try {
            o.put("memNotify", Memories.enabled(c));
            o.put("notifOk", Build.VERSION.SDK_INT < 33 || c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == android.content.pm.PackageManager.PERMISSION_GRANTED);
        } catch (Exception ignored) { }
        return o.toString();
    }

    /** Muda as opções vindas da tela: {enabled, wifiOnly, charging, videos, folders:[...]} */
    static void apply(Context c, JSONObject o) {
        SharedPreferences.Editor e = sp(c).edit();
        for (String k : new String[]{"enabled", "wifiOnly", "charging", "videos", "freeAuto", "memNotify"}) {
            if (o.has(k)) e.putBoolean(k, o.optBoolean(k));
        }
        if (o.has("freeDays")) { e.putInt("freeDays", Math.max(0, Math.min(3650, o.optInt("freeDays", 30)))); Space.forget(); }
        if (o.has("folders")) {
            JSONArray a = o.optJSONArray("folders");
            Set<String> s = new HashSet<>();
            if (a != null) for (int i = 0; i < a.length(); i++) s.add(a.optString(i));
            e.putStringSet("folders", s);
        }
        e.apply();
        schedule(c);
        Memories.schedule(c);
        if (o.optBoolean("enabled", false)) runNow(c);
    }

    // ---------------- agendamento ----------------
    static void schedule(Context c) {
        SharedPreferences p = sp(c);
        WorkManager wm = WorkManager.getInstance(c);
        if (!p.getBoolean("enabled", false)) {
            wm.cancelUniqueWork("lumen-auto");
            wm.cancelUniqueWork("lumen-new");
            return;
        }
        watch(c, ExistingWorkPolicy.REPLACE);
        Constraints cons = new Constraints.Builder()
                .setRequiredNetworkType(p.getBoolean("wifiOnly", true) ? NetworkType.UNMETERED : NetworkType.CONNECTED)
                .setRequiresCharging(p.getBoolean("charging", false))
                .build();
        PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(BackupWorker.class, 15, TimeUnit.MINUTES)
                .setConstraints(cons)
                .build();
        wm.enqueueUniquePeriodicWork("lumen-auto", ExistingPeriodicWorkPolicy.UPDATE, req);
    }

    /**
     * Backup na hora: o Android avisa quando entra foto ou vídeo novo na galeria e o backup roda
     * alguns segundos depois (respeitando "só no Wi-Fi" e "só carregando").
     * Esse aviso vale uma vez; depois de cada backup ele é armado de novo.
     */
    static void watch(Context c, ExistingWorkPolicy policy) {
        SharedPreferences p = sp(c);
        if (!p.getBoolean("enabled", false)) return;
        Constraints.Builder b = new Constraints.Builder()
                .setRequiredNetworkType(p.getBoolean("wifiOnly", true) ? NetworkType.UNMETERED : NetworkType.CONNECTED)
                .setRequiresCharging(p.getBoolean("charging", false))
                .addContentUriTrigger(android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI, true)
                .setTriggerContentUpdateDelay(java.time.Duration.ofSeconds(8))   // espera a câmera terminar de gravar
                .setTriggerContentMaxDelay(java.time.Duration.ofSeconds(60));
        if (p.getBoolean("videos", true)) b.addContentUriTrigger(android.provider.MediaStore.Video.Media.EXTERNAL_CONTENT_URI, true);
        OneTimeWorkRequest req = new OneTimeWorkRequest.Builder(BackupWorker.class)
                .setConstraints(b.build())
                .setInputData(new Data.Builder().putBoolean("watch", true).build())
                .build();
        WorkManager.getInstance(c).enqueueUniqueWork("lumen-new", policy, req);
    }

    /** Backup agora (botão, ou ao abrir o app). */
    static void runNow(Context c) {
        OneTimeWorkRequest req = new OneTimeWorkRequest.Builder(BackupWorker.class)
                .setInputData(new Data.Builder().putBoolean("manual", true).build())
                .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
                .build();
        WorkManager.getInstance(c).enqueueUniqueWork("lumen-now", ExistingWorkPolicy.KEEP, req);
    }

    // ---------------- o backup em si ----------------
    static final class Item {
        long id, size, taken, mod;
        String name, mime;
        boolean video;
        Uri uri;
        String hash;
        long bytes;
    }

    static String deviceName(Context c) {
        String n = null;
        try { n = Settings.Global.getString(c.getContentResolver(), Settings.Global.DEVICE_NAME); } catch (Exception ignored) { }
        if (n == null || n.trim().isEmpty()) n = Build.MODEL;
        return n.trim();
    }

    private static void status(Context c, int done, int total, String current) {
        sp(c).edit().putInt("st_done", done).putInt("st_total", total).putString("st_current", current == null ? "" : current).apply();
    }

    private static void finish(Context c, String error, int pending) {
        SharedPreferences.Editor e = sp(c).edit().putString("st_error", error == null ? "" : error).putInt("st_pending", pending)
                .putInt("st_done", 0).putInt("st_total", 0).putString("st_current", "");
        if (error == null) e.putLong("st_last", System.currentTimeMillis());
        e.apply();
    }

    static boolean unmetered(Context c) {
        try {
            ConnectivityManager cm = c.getSystemService(ConnectivityManager.class);
            Network n = cm.getActiveNetwork();
            NetworkCapabilities cap = n == null ? null : cm.getNetworkCapabilities(n);
            return cap != null && cap.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED);
        } catch (Exception e) {
            return false;
        }
    }

    static boolean charging(Context c) {
        Intent b = c.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        int s = b == null ? -1 : b.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
        return s == BatteryManager.BATTERY_STATUS_CHARGING || s == BatteryManager.BATTERY_STATUS_FULL;
    }

    private static List<Item> query(Context c, Set<String> buckets, boolean videos) {
        List<Item> out = new ArrayList<>();
        if (buckets.isEmpty()) return out;
        Uri files = MediaStore.Files.getContentUri("external");
        String[] proj = {
                MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.MIME_TYPE,
                MediaStore.MediaColumns.SIZE, MediaStore.MediaColumns.DATE_TAKEN, MediaStore.MediaColumns.DATE_MODIFIED,
                MediaStore.Files.FileColumns.MEDIA_TYPE, MediaStore.MediaColumns.BUCKET_ID,
        };
        StringBuilder sel = new StringBuilder(MediaStore.Files.FileColumns.MEDIA_TYPE + " IN (" + MediaStore.Files.FileColumns.MEDIA_TYPE_IMAGE);
        if (videos) sel.append(",").append(MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO);
        sel.append(") AND ").append(MediaStore.MediaColumns.BUCKET_ID).append(" IN (");
        List<String> args = new ArrayList<>();
        int i = 0;
        for (String b : buckets) { sel.append(i++ == 0 ? "?" : ",?"); args.add(b); }
        sel.append(")");
        if (Build.VERSION.SDK_INT >= 29) sel.append(" AND ").append(MediaStore.MediaColumns.IS_PENDING).append("=0");
        try (Cursor cur = c.getContentResolver().query(files, proj, sel.toString(), args.toArray(new String[0]), MediaStore.MediaColumns.DATE_ADDED + " DESC")) {
            if (cur == null) return out;
            while (cur.moveToNext()) {
                Item it = new Item();
                it.id = cur.getLong(0);
                it.name = cur.getString(1);
                it.mime = cur.getString(2);
                it.size = cur.getLong(3);
                it.taken = cur.isNull(4) ? 0 : cur.getLong(4);
                it.mod = cur.getLong(5);
                it.video = cur.getInt(6) == MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO;
                if (it.taken <= 0) it.taken = it.mod * 1000L;
                if (it.name == null) it.name = (it.video ? "VID_" : "IMG_") + it.id + (it.video ? ".mp4" : ".jpg");
                it.uri = ContentUris.withAppendedId(it.video ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI : MediaStore.Images.Media.EXTERNAL_CONTENT_URI, it.id);
                out.add(it);
            }
        } catch (Exception ignored) { }
        return out;
    }

    /** Abre o arquivo; com a permissão de localização, pega o original com o GPS. */
    private static InputStream open(Context c, Uri u) throws IOException {
        ContentResolver cr = c.getContentResolver();
        if (Build.VERSION.SDK_INT >= 29 && has(c, Manifest.permission.ACCESS_MEDIA_LOCATION)) {
            try {
                InputStream in = cr.openInputStream(MediaStore.setRequireOriginal(u));
                if (in != null) return in;
            } catch (SecurityException | UnsupportedOperationException ignored) { }
        }
        InputStream in = cr.openInputStream(u);
        if (in == null) throw new IOException("não consegui abrir o arquivo");
        return in;
    }

    private static void hash(Context c, Item it) throws IOException {
        try (InputStream in = open(c, it.uri)) {
            MessageDigest md = MessageDigest.getInstance("SHA-1");
            byte[] buf = new byte[65536];
            long n = 0;
            int r;
            while ((r = in.read(buf)) > 0) { md.update(buf, 0, r); n += r; }
            StringBuilder sb = new StringBuilder();
            for (byte b : md.digest()) sb.append(String.format("%02x", b));
            it.hash = sb.toString();
            it.bytes = n;
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IOException(e);
        }
    }

    private static void upload(Context c, Server srv, Item it, String device) throws IOException {
        HttpURLConnection con = srv.openPut("/api/backup", it.bytes);
        con.setRequestProperty("Content-Type", it.mime == null ? "application/octet-stream" : it.mime);
        con.setRequestProperty("X-Name", enc(it.name));
        con.setRequestProperty("X-Device", enc(device));
        con.setRequestProperty("X-Taken", String.valueOf(it.taken));
        con.setRequestProperty("X-Hash", it.hash);
        con.setRequestProperty("X-Size", String.valueOf(it.bytes));
        try (InputStream in = open(c, it.uri); OutputStream o = con.getOutputStream()) {
            byte[] buf = new byte[65536];
            long left = it.bytes;
            int r;
            while (left > 0 && (r = in.read(buf, 0, (int) Math.min(buf.length, left))) > 0) { o.write(buf, 0, r); left -= r; }
            if (left != 0) throw new IOException("o arquivo mudou durante o envio");
        }
        int code = con.getResponseCode();
        InputStream body = code >= 400 ? con.getErrorStream() : con.getInputStream();
        String txt = body == null ? "" : new String(Server.readAll(body), StandardCharsets.UTF_8);
        con.disconnect();
        if (code == 401) throw new Auth();
        if (code >= 400) {
            String msg = txt;
            try { msg = new JSONObject(txt).optString("error", txt); } catch (Exception ignored) { }
            if (code >= 500) throw new IOException("erro " + code + " no servidor: " + msg);
            throw new Refused(msg);
        }
    }

    /** o servidor pediu login de novo */
    static final class Auth extends IOException { Auth() { super("O servidor pediu senha: abra o app e entre de novo"); } }
    /** o servidor recusou este arquivo (não adianta tentar de novo agora) */
    static final class Refused extends IOException { Refused(String m) { super(m); } }

    /** envia; se a conexão falhar, espera um pouco e tenta mais 2 vezes (procurando o servidor de novo) */
    private static void uploadRetry(Context c, Server srv, Item it, String device, BackupWorker worker) throws IOException {
        IOException last = null;
        for (int attempt = 0; attempt < 3; attempt++) {
            if (worker != null && worker.isStopped()) throw new IOException("parado");
            try { upload(c, srv, it, device); return; }
            catch (Auth | Refused e) { throw e; }
            catch (IOException e) {
                last = e;
                try { Thread.sleep(2000L * (attempt + 1)); } catch (InterruptedException ie) { Thread.currentThread().interrupt(); throw e; }
                srv.reset();
                if (srv.find() == null) throw e;
            }
        }
        throw last;
    }

    private static String enc(String s) {
        try { return URLEncoder.encode(s, "UTF-8").replace("+", "%20"); } catch (Exception e) { return "arquivo"; }
    }

    /** Roda um backup completo. worker pode ser null. */
    /** Roda o backup. Se pedirem outro enquanto este roda (foto nova chegou), roda de novo no fim. */
    static void run(Context c, BackupWorker worker, boolean manual) {
        for (int i = 0; i < 5; i++) {
            if (!runOnce(c, worker, manual)) return;     // outro backup está rodando: ele roda de novo no fim
            if (!AGAIN.getAndSet(false)) return;
            if (worker != null && worker.isStopped()) return;
        }
    }

    private static boolean runOnce(Context c, BackupWorker worker, boolean manual) {
        if (!RUNNING.compareAndSet(false, true)) { AGAIN.set(true); return false; }
        boolean uploaded = false, skipped = false;
        int pending = 0, failed = 0;
        String error = null, lastFail = null;
        try {
            notifyUi(false);
            SharedPreferences p = sp(c);
            if (!manual && !p.getBoolean("enabled", false)) { skipped = true; return true; }
            if ("denied".equals(permission(c))) { error = "Sem permissão para ler as fotos"; return true; }
            // fora das condições escolhidas (Wi-Fi / carregando): tenta de novo na próxima rodada
            if (!manual && p.getBoolean("wifiOnly", true) && !unmetered(c)) { skipped = true; return true; }
            if (!manual && p.getBoolean("charging", false) && !charging(c)) { skipped = true; return true; }

            Server srv = Server.get(c);
            if (srv.find() == null) { error = "Servidor não encontrado. Em casa, confira o Wi-Fi; fora, ligue o Tailscale."; return true; }

            forgetFolders();
            Store store = Store.get(c);
            List<Item> all = query(c, selected(c), p.getBoolean("videos", true) && canReadVideos(c));
            List<Item> todo = new ArrayList<>();
            for (Item it : all) if (!store.isDone(it.id, it.mod)) todo.add(it);
            pending = todo.size();
            if (todo.isEmpty()) return true;

            String device = deviceName(c);
            int total = todo.size(), done = 0;
            status(c, 0, total, "");
            if (worker != null) worker.progress("Backup de fotos", 0, total);

            for (int start = 0; start < todo.size(); start += 30) {
                List<Item> batch = todo.subList(start, Math.min(todo.size(), start + 30));
                // 1) calcula o hash e pergunta ao servidor o que ele já tem
                JSONArray hs = new JSONArray();
                List<Item> ok = new ArrayList<>();
                for (Item it : batch) {
                    if (worker != null && worker.isStopped()) return true;
                    try { hash(c, it); hs.put(it.hash); ok.add(it); }
                    catch (IOException e) { done++; pending--; } // arquivo sumiu ou ilegível: pula
                }
                Set<String> have = new HashSet<>();
                if (hs.length() > 0) {
                    Server.Resp r = srv.request("POST", "/api/check", new JSONObject().put("hashes", hs).toString().getBytes(StandardCharsets.UTF_8));
                    if (r.status == 401) { error = "O servidor pediu senha: abra o app e entre de novo"; return true; }
                    if (r.status >= 400) throw new IOException("erro " + r.status + " no servidor");
                    JSONArray a = new JSONObject(r.text()).optJSONArray("have");
                    if (a != null) for (int i = 0; i < a.length(); i++) have.add(a.optString(i));
                }
                // 2) envia só o que falta
                for (Item it : ok) {
                    if (worker != null && worker.isStopped()) return true;
                    if (!have.contains(it.hash)) {
                        status(c, done, total, it.name);
                        if (worker != null) worker.progress("Enviando " + (done + 1) + " de " + total, done, total);
                        notifyUi(false);
                        try {
                            uploadRetry(c, srv, it, device, worker);
                            uploaded = true;
                        } catch (Auth e) {
                            error = e.getMessage();
                            return true;
                        } catch (IOException e) {
                            if (worker != null && worker.isStopped()) return true;
                            // um arquivo com problema não para o backup: pula e tenta de novo na próxima vez
                            failed++;
                            lastFail = it.name + ": " + (e.getMessage() == null ? e.toString() : e.getMessage());
                            if (srv.find() == null) { error = "A conexão com o servidor caiu. Tento de novo no próximo backup."; return true; }
                            done++;
                            status(c, done, total, it.name);
                            continue;
                        }
                    }
                    store.mark(it.id, it.mod, it.hash);
                    done++;
                    pending--;
                    status(c, done, total, it.name);
                }
                if (uploaded) notifyUi(true);
            }
        } catch (Exception e) {
            error = e.getMessage() == null ? e.toString() : e.getMessage();
        } finally {
            if (error == null && failed > 0)
                error = (failed == 1 ? "1 arquivo não foi enviado" : failed + " arquivos não foram enviados") + " (" + lastFail + "). Tento de novo no próximo backup.";
            RUNNING.set(false);
            if (skipped) status(c, 0, 0, "");
            else finish(c, error, Math.max(0, pending));
            notifyUi(uploaded);
        }
        return true;
    }

    private static void notifyUi(boolean uploaded) {
        Listener l = listener;
        if (l != null) l.changed(uploaded);
    }

    // ---------------- notificação de progresso ----------------
    static ForegroundInfo foregroundInfo(Context c, String text, int done, int total) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Backup de fotos", NotificationManager.IMPORTANCE_LOW);
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
        PendingIntent pi = PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new Notification.Builder(c, CHANNEL)
                .setSmallIcon(android.R.drawable.stat_sys_upload)
                .setContentTitle("Lumen")
                .setContentText(text)
                .setProgress(total, done, total == 0)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setContentIntent(pi)
                .build();
        if (Build.VERSION.SDK_INT >= 29) return new ForegroundInfo(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        return new ForegroundInfo(NOTIF_ID, n);
    }
}
