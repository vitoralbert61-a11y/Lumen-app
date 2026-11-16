package br.vitor.lumen;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.work.ForegroundInfo;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

/** Roda o backup em segundo plano (WorkManager), com notificação de progresso quando o Android deixa. */
public class BackupWorker extends Worker {
    private boolean foregroundTried, foregroundOk;
    private long lastNotify;

    public BackupWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        Backup.run(getApplicationContext(), this, getInputData().getBoolean("manual", false));
        return Result.success();
    }

    @NonNull
    @Override
    public ForegroundInfo getForegroundInfo() {
        return Backup.foregroundInfo(getApplicationContext(), "Backup de fotos", 0, 0);
    }

    /** Atualiza a notificação (no máximo 1x por segundo). Se o Android não permitir, segue sem ela. */
    void progress(String text, int done, int total) {
        long now = System.currentTimeMillis();
        if (foregroundTried && !foregroundOk) return;
        if (now - lastNotify < 1000 && done != 0) return;
        lastNotify = now;
        try {
            setForegroundAsync(Backup.foregroundInfo(getApplicationContext(), text, done, total)).get();
            foregroundOk = true;
        } catch (Throwable t) {
            foregroundOk = false;
        }
        foregroundTried = true;
    }
}
