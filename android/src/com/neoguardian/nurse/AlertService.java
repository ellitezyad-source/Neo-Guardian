package com.neoguardian.nurse;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Checks the Pico every few seconds, also with the screen off, and alerts the nurse. */
public class AlertService extends Service {
    private static final int ONGOING = 1, CRY = 2, LOST = 3;
    private static final long EVERY_MS = 4000;
    private static final String STOP = "stop", URGENT = "urgent_chime", CARE = "care_chime";

    private NotificationManager notes;
    private ConnectivityManager net;
    private PowerManager.WakeLock awake;
    private HandlerThread thread;
    private Handler worker;
    private volatile Network wifi;
    private Watch watch;
    private volatile String statusText = "";

    private final ConnectivityManager.NetworkCallback onWifi = new ConnectivityManager.NetworkCallback() {
        @Override
        public void onAvailable(Network n) {
            // The Pico's Wi-Fi has no internet, so Android would send our traffic over mobile data. This keeps it on the Wi-Fi.
            wifi = n;
            net.bindProcessToNetwork(n);
        }

        @Override
        public void onLost(Network n) {
            if (n.equals(wifi)) { wifi = null; net.bindProcessToNetwork(null); }
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        notes = getSystemService(NotificationManager.class);
        net = getSystemService(ConnectivityManager.class);
        makeChannels();
        watch = new Watch(SystemClock.elapsedRealtime());
        awake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "neoguardian:alerts");
        awake.acquire();
        net.requestNetwork(new NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
                .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build(), onWifi);
        thread = new HandlerThread("pico");
        thread.start();
        worker = new Handler(thread.getLooper());
        worker.post(check);
    }

    @Override
    public int onStartCommand(Intent i, int flags, int id) {
        if (i != null && STOP.equals(i.getAction())) { stopSelf(); return START_NOT_STICKY; }
        Notification n = ongoing(statusText.isEmpty() ? "Connecting to the incubator" : statusText);
        if (Build.VERSION.SDK_INT >= 29) startForeground(ONGOING, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE);
        else startForeground(ONGOING, n);
        return START_STICKY;
    }

    private final Runnable check = new Runnable() {
        @Override
        public void run() {
            try {
                JSONObject d = new JSONObject(get(MainActivity.HOME + "latest"));
                boolean timesMissing = d.isNull("care_fed_min") || d.isNull("care_diaper_min");
                tell(watch.answer(SystemClock.elapsedRealtime(), d.optBoolean("waiting"), d.optDouble("laptop_age_s", 0),
                        d.optLong("id"), d.optString("level"), d.optDouble("age_s", 0), timesMissing));
                if (watch.working()) {
                    notes.cancel(LOST);
                    status("Listening to Bed 1");
                }
            } catch (Exception e) {
                tell(watch.noAnswer(SystemClock.elapsedRealtime()));
            }
            worker.postDelayed(this, EVERY_MS);
        }
    };

    private void tell(Watch.Tell what) {
        switch (what) {
            case ALL_CALM:
                notes.cancel(CRY);
                break;
            case URGENT:
                notes.notify(CRY, alert(URGENT, "Urgent cry at Bed 1", "Go to the baby now."));
                break;
            case ASK_TIMES:
                notes.notify(CRY, alert(CARE, "Bed 1 is crying, not urgent", "When was the baby last fed and changed? Tap to enter."));
                break;
            case NOT_URGENT:
                notes.notify(CRY, alert(CARE, "Bed 1 is crying, not urgent", "Tap to see what to check first."));
                break;
            case LOST_PICO:
                status("No contact with the incubator");
                notes.notify(LOST, alert(URGENT, "Lost contact with the incubator", "Check the baby. Then check that this phone is on the NeoGuardian-Pico Wi-Fi."));
                break;
            case LOST_LAPTOP:
                status("Cry alerts are not working");
                notes.notify(LOST, alert(URGENT, "Cry alerts are not working", "The AI laptop is not connected to the incubator. Check the baby yourself."));
                break;
            default:
        }
    }

    private void status(String text) {
        if (text.equals(statusText)) return;
        statusText = text;
        notes.notify(ONGOING, ongoing(text));
    }

    private static String get(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(4000);
        c.setReadTimeout(4000);
        c.setUseCaches(false);
        c.setRequestProperty("Connection", "close");      // the Pico serves one connection at a time
        try (InputStream in = c.getInputStream()) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] b = new byte[2048];
            for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
            return out.toString("UTF-8");
        } finally {
            c.disconnect();
        }
    }

    /** The tablet chime from the NeoGuardian film. The urgent version repeats it. */
    private Uri sound(int id) { return Uri.parse("android.resource://" + getPackageName() + "/" + id); }

    private void makeChannels() {
        // Android never changes the sound of a channel, so version 1.0 channels are replaced
        notes.deleteNotificationChannel("urgent");
        notes.deleteNotificationChannel("care");
        NotificationChannel urgent = new NotificationChannel(URGENT, "Urgent alerts", NotificationManager.IMPORTANCE_HIGH);
        urgent.setSound(sound(R.raw.alert_urgent), new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
        urgent.setVibrationPattern(new long[]{0, 600, 200, 600, 200, 600});
        urgent.enableVibration(true);
        urgent.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        NotificationChannel care = new NotificationChannel(CARE, "Cries that are not urgent", NotificationManager.IMPORTANCE_HIGH);
        care.setSound(sound(R.raw.alert), new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).build());
        care.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        notes.createNotificationChannel(urgent);
        notes.createNotificationChannel(care);
        notes.createNotificationChannel(new NotificationChannel("status", "Connection status", NotificationManager.IMPORTANCE_LOW));
    }

    private PendingIntent open(boolean bed) {
        return PendingIntent.getActivity(this, bed ? 1 : 0, new Intent(this, MainActivity.class).putExtra("bed", bed),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private Notification alert(String channel, String title, String text) {
        return new Notification.Builder(this, channel).setSmallIcon(R.drawable.alert).setContentTitle(title).setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(text)).setColor(channel.equals(URGENT) ? 0xFFB3261E : 0xFF2E5FA8)
                .setCategory(Notification.CATEGORY_ALARM).setContentIntent(open(true)).setAutoCancel(true).build();
    }

    private Notification ongoing(String text) {
        PendingIntent stop = PendingIntent.getService(this, 2, new Intent(this, AlertService.class).setAction(STOP), PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this, "status").setSmallIcon(R.drawable.alert).setContentTitle("NeoGuardian").setContentText(text)
                .setContentIntent(open(false)).setOngoing(true)
                .addAction(new Notification.Action.Builder(null, "Stop alerts", stop).build()).build();
    }

    @Override
    public void onDestroy() {
        worker.removeCallbacksAndMessages(null);
        thread.quitSafely();
        net.unregisterNetworkCallback(onWifi);
        net.bindProcessToNetwork(null);
        awake.release();
        notes.cancel(CRY);
        notes.cancel(LOST);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent i) { return null; }
}
