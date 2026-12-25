package br.vitor.lumen;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Build;

import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Calendar;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.TimeUnit;

/**
 * Notificações de lembranças, como no Google Fotos: no máximo uma por dia, de manhã ou à tarde.
 * "Neste dia" pode avisar todo dia que tiver; viagens, meses e pessoas avisam uma vez só cada,
 * e no máximo a cada 3 dias. Tocar abre a lembrança no app.
 */
final class Memories {
    private Memories() { }

    static final String CHANNEL = "lembrancas";
    static final String EXTRA = "lumen_memory";

    static boolean enabled(Context c) { return Backup.sp(c).getBoolean("memNotify", true); }

    /** confere a cada 3 horas (só com internet); quem decide se avisa é o horário e o que já foi avisado */
    static void schedule(Context c) {
        WorkManager wm = WorkManager.getInstance(c);
        if (!enabled(c)) { wm.cancelUniqueWork("lumen-memories"); return; }
        PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(Job.class, 3, TimeUnit.HOURS)
                .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build();
        wm.enqueueUniquePeriodicWork("lumen-memories", ExistingPeriodicWorkPolicy.KEEP, req);
    }

    public static class Job extends Worker {
        public Job(@NonNull Context c, @NonNull WorkerParameters p) { super(c, p); }

        @NonNull
        @Override
        public Result doWork() {
            try { check(getApplicationContext(), false); } catch (Exception ignored) { }
            return Result.success();
        }
    }

    private static String today() {
        Calendar k = Calendar.getInstance();
        return k.get(Calendar.YEAR) + "-" + (k.get(Calendar.MONTH) + 1) + "-" + k.get(Calendar.DAY_OF_MONTH);
    }

    /** Confere as lembranças e avisa se for a hora. force: ignora horário e limites (para testar). Devolve o título avisado ou null. */
    static String check(Context c, boolean force) throws Exception {
        if (!force && !enabled(c)) return null;
        SharedPreferences p = Backup.sp(c);
        int hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY);
        if (!force && (hour < 9 || hour >= 21)) return null;                 // nada de madrugada
        String day = today();
        if (!force && day.equals(p.getString("memDay", ""))) return null;     // já avisou hoje

        Server srv = Server.get(c);
        if (srv.find() == null) return null;
        Server.Resp r = srv.request("GET", "/api/memories", null);
        if (r.status != 200) return null;
        JSONArray list = new JSONObject(r.text()).optJSONArray("memories");
        if (list == null || list.length() == 0) return null;

        Set<String> seen = new HashSet<>(p.getStringSet("memSeen", new HashSet<>()));
        long lastOther = p.getLong("memOtherAt", 0);
        JSONObject pick = null;
        String pickKey = null;
        for (int i = 0; i < list.length(); i++) {
            JSONObject m = list.getJSONObject(i);
            String kind = m.optString("kind"), key = m.optString("key");
            if (key.isEmpty() || m.optLong("cover", 0) <= 0) continue;
            // "Neste dia" muda todo dia; os outros, uma vez só
            String k = "dia".equals(kind) ? "dia-" + day : key;
            if (!force && seen.contains(k)) continue;
            if (!"dia".equals(kind) && !force && System.currentTimeMillis() - lastOther < 3 * 86400000L) continue;
            pick = m;
            pickKey = k;
            break; // a lista já vem na ordem de importância
        }
        if (pick == null) return null;

        Bitmap img = null;
        try {
            Server.Resp t = srv.request("GET", "/api/preview/" + pick.getLong("cover"), null);
            if (t.status == 200) img = scaled(t.body, 1080);
        } catch (Exception ignored) { }
        if (img == null) try {
            Server.Resp t = srv.request("GET", "/api/thumb/" + pick.getLong("cover"), null);
            if (t.status == 200) img = BitmapFactory.decodeByteArray(t.body, 0, t.body.length);
        } catch (Exception ignored) { }

        show(c, pick.optString("key"), pick.optString("title"), pick.optString("subtitle"), img);

        seen.add(pickKey);
        if (seen.size() > 400) seen.clear(); // não deixa crescer sem fim
        SharedPreferences.Editor e = p.edit().putStringSet("memSeen", seen).putString("memDay", day);
        if (!"dia".equals(pick.optString("kind"))) e.putLong("memOtherAt", System.currentTimeMillis());
        e.apply();
        return pick.optString("title");
    }

    private static Bitmap scaled(byte[] data, int max) {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(data, 0, data.length, o);
        int s = 1;
        while (Math.max(o.outWidth, o.outHeight) / (s * 2) >= max) s *= 2;
        o = new BitmapFactory.Options();
        o.inSampleSize = s;
        return BitmapFactory.decodeByteArray(data, 0, data.length, o);
    }

    private static void show(Context c, String key, String title, String subtitle, Bitmap img) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) return;
        if (nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Lembranças", NotificationManager.IMPORTANCE_DEFAULT);
            ch.setDescription("Fotos de anos anteriores, viagens e momentos com pessoas");
            nm.createNotificationChannel(ch);
        }
        Intent open = new Intent(c, MainActivity.class)
                .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra(EXTRA, key);
        PendingIntent pi = PendingIntent.getActivity(c, key.hashCode(), open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = new Notification.Builder(c, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_lumen)
                .setContentTitle(title)
                .setContentText(subtitle.isEmpty() ? "Toque para ver" : subtitle)
                .setContentIntent(pi)
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_RECOMMENDATION);
        if (img != null) {
            b.setLargeIcon(img);
            b.setStyle(new Notification.BigPictureStyle().bigPicture(img).bigLargeIcon((Bitmap) null).setSummaryText(subtitle));
        }
        nm.notify(4700, b.build());
    }
}
