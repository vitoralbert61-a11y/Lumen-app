package br.vitor.lumen;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

/** Lista local do que este celular já mandou para o servidor (id do MediaStore + data de modificação). */
final class Store extends SQLiteOpenHelper {
    private static Store inst;

    static synchronized Store get(Context c) {
        if (inst == null) inst = new Store(c.getApplicationContext());
        return inst;
    }

    private Store(Context c) { super(c, "backup.db", null, 1); }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE done(id INTEGER PRIMARY KEY, mod INTEGER, hash TEXT, at INTEGER)");
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int a, int b) { }

    boolean isDone(long id, long mod) {
        try (Cursor c = getReadableDatabase().rawQuery("SELECT 1 FROM done WHERE id=? AND mod=?", new String[]{String.valueOf(id), String.valueOf(mod)})) {
            return c.moveToFirst();
        }
    }

    void mark(long id, long mod, String hash) {
        ContentValues v = new ContentValues();
        v.put("id", id);
        v.put("mod", mod);
        v.put("hash", hash);
        v.put("at", System.currentTimeMillis());
        getWritableDatabase().insertWithOnConflict("done", null, v, SQLiteDatabase.CONFLICT_REPLACE);
    }

    /** id -> {data de modificação, hash} de tudo que já foi para o servidor */
    java.util.Map<Long, String[]> all() {
        java.util.Map<Long, String[]> m = new java.util.HashMap<>();
        try (Cursor c = getReadableDatabase().rawQuery("SELECT id, mod, hash FROM done", null)) {
            while (c.moveToNext()) m.put(c.getLong(0), new String[]{String.valueOf(c.getLong(1)), c.getString(2)});
        }
        return m;
    }

    int count() {
        try (Cursor c = getReadableDatabase().rawQuery("SELECT COUNT(*) FROM done", null)) {
            return c.moveToFirst() ? c.getInt(0) : 0;
        }
    }
}
