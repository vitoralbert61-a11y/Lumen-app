package br.vitor.lumen;

import android.content.ContentUris;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Liberar espaço: acha as fotos e vídeos deste celular que já estão guardados no Lumen
 * e prepara o pedido para apagar do celular. Só entra o que:
 *  - este celular mesmo enviou (ou o servidor já tinha) e não mudou desde então (mesmo id e data de modificação);
 *  - o servidor confirma agora que está guardado (fora da lixeira, arquivo inteiro no disco);
 *  - é mais antigo que o número de dias escolhido.
 * Quem apaga é o Android, depois da confirmação do usuário (ou sem perguntar, se ele deu "Gerenciar mídia").
 */
final class Space {
    private Space() { }

    static final class Found {
        final List<Uri> uris = new ArrayList<>();
        long bytes;
        String error;
    }

    private static final AtomicBoolean BUSY = new AtomicBoolean();
    private static volatile Found last;
    private static volatile long lastAt;

    static boolean supported() { return Build.VERSION.SDK_INT >= 30; }

    /** a versão da Play Store não declara "Gerenciar mídia" */
    static boolean declaresManage(Context c) {
        try {
            String[] l = c.getPackageManager().getPackageInfo(c.getPackageName(), android.content.pm.PackageManager.GET_PERMISSIONS).requestedPermissions;
            return l != null && java.util.Arrays.asList(l).contains("android.permission.MANAGE_MEDIA");
        } catch (Exception e) {
            return false;
        }
    }

    static boolean canManage(Context c) {
        return Build.VERSION.SDK_INT >= 31 && MediaStore.canManageMedia(c);
    }

    static boolean busy() { return BUSY.get(); }

    static Found last() { return last; }

    static void forget() { last = null; lastAt = 0; }

    static void put(JSONObject o, Context c) {
        SharedPreferences p = Backup.sp(c);
        try {
            o.put("freeAuto", p.getBoolean("freeAuto", false));
            o.put("freeDays", p.getInt("freeDays", 30));
            o.put("freeSupported", supported());
            o.put("freeManage", canManage(c));
            o.put("freeManageAsk", Build.VERSION.SDK_INT >= 31 && declaresManage(c));
            JSONObject f = new JSONObject();
            Found l = last;
            f.put("busy", BUSY.get());
            if (l != null) {
                f.put("count", l.uris.size());
                f.put("bytes", l.bytes);
                f.put("error", l.error == null ? "" : l.error);
                f.put("at", lastAt);
            }
            f.put("freedCount", p.getInt("freedCount", 0));
            f.put("freedBytes", p.getLong("freedBytes", 0));
            f.put("freedAt", p.getLong("freedAt", 0));
            o.put("free", f);
        } catch (Exception ignored) { }
    }

    /** Procura o que pode sair do celular. Roda fora da tela (faz rede). Devolve null se já está procurando. */
    static Found scan(Context c) {
        if (!BUSY.compareAndSet(false, true)) return null;
        Found out = new Found();
        try {
            if (!supported()) { out.error = "Precisa do Android 11 ou mais novo"; return out; }
            if ("denied".equals(Backup.permission(c))) { out.error = "Sem permissão para ver as fotos"; return out; }
            int days = Backup.sp(c).getInt("freeDays", 30);
            long cutoff = System.currentTimeMillis() - days * 86400000L;

            // 1) o que este celular já mandou (id -> data de modificação e hash)
            Map<Long, String[]> done = Store.get(c).all();
            if (done.isEmpty()) return out;

            // 2) o que ainda está no celular, sem ter mudado, e é antigo o bastante
            Uri files = MediaStore.Files.getContentUri("external");
            String[] proj = {MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DATE_MODIFIED, MediaStore.MediaColumns.DATE_TAKEN,
                    MediaStore.MediaColumns.SIZE, MediaStore.Files.FileColumns.MEDIA_TYPE};
            String sel = MediaStore.Files.FileColumns.MEDIA_TYPE + " IN (" + MediaStore.Files.FileColumns.MEDIA_TYPE_IMAGE + ","
                    + MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO + ") AND " + MediaStore.MediaColumns.IS_PENDING + "=0";
            List<long[]> cand = new ArrayList<>(); // id, size, tipo
            List<String> hashes = new ArrayList<>();
            try (Cursor cur = c.getContentResolver().query(files, proj, sel, null, null)) {
                if (cur != null) while (cur.moveToNext()) {
                    long id = cur.getLong(0);
                    String[] d = done.get(id);
                    if (d == null || !String.valueOf(cur.getLong(1)).equals(d[0]) || d[1] == null || d[1].isEmpty()) continue;
                    long taken = cur.isNull(2) ? cur.getLong(1) * 1000L : cur.getLong(2);
                    if (days > 0 && taken > cutoff) continue;
                    cand.add(new long[]{id, cur.getLong(3), cur.getInt(4)});
                    hashes.add(d[1]);
                }
            }
            if (cand.isEmpty()) return out;

            // 3) o servidor confirma, agora, que guardou cada um
            Server srv = Server.get(c);
            if (srv.find() == null) { out.error = "Servidor não encontrado. Em casa, confira o Wi-Fi; fora, ligue o Tailscale."; return out; }
            java.util.Set<String> safe = new java.util.HashSet<>();
            for (int i = 0; i < hashes.size(); i += 500) {
                JSONArray a = new JSONArray();
                for (String h : hashes.subList(i, Math.min(hashes.size(), i + 500))) a.put(h);
                Server.Resp r = srv.request("POST", "/api/verify", new JSONObject().put("hashes", a).toString().getBytes(StandardCharsets.UTF_8));
                if (r.status == 404) { out.error = "Atualize o Lumen no Umbrel (1.5.1 ou mais nova) para liberar espaço"; return out; }
                if (r.status == 401) { out.error = "O servidor pediu senha: entre de novo"; return out; }
                if (r.status >= 400) { out.error = "Erro " + r.status + " no servidor"; return out; }
                JSONArray s = new JSONObject(r.text()).optJSONArray("safe");
                if (s != null) for (int k = 0; k < s.length(); k++) safe.add(s.optString(k));
            }
            for (int i = 0; i < cand.size(); i++) {
                if (!safe.contains(hashes.get(i))) continue;
                long[] x = cand.get(i);
                boolean video = x[2] == MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO;
                out.uris.add(ContentUris.withAppendedId(video ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI : MediaStore.Images.Media.EXTERNAL_CONTENT_URI, x[0]));
                out.bytes += x[1];
            }
            return out;
        } catch (Exception e) {
            out.error = e.getMessage() == null ? e.toString() : e.getMessage();
            return out;
        } finally {
            last = out;
            lastAt = System.currentTimeMillis();
            BUSY.set(false);
        }
    }

    /** Depois que o Android apagou: guarda o total liberado. */
    static void freed(Context c, int n, long bytes) {
        SharedPreferences p = Backup.sp(c);
        p.edit().putInt("freedCount", n).putLong("freedBytes", bytes).putLong("freedAt", System.currentTimeMillis()).apply();
        Backup.forgetFolders();
        forget();
    }

}
