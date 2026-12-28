package ly.heetlak.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final String[] SOUND_EVENTS = {
        "new_order", "order_accepted", "order_preparing", "driver_assigned",
        "driver_nearby", "order_picked_up", "order_delivered", "payment_success",
        "payment_failed", "new_message", "urgent_alert", "general_notification"
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        createNotificationChannels();
    }

    private void createNotificationChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        AudioAttributes attrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
        for (String ev : SOUND_EVENTS) {
            int resId = getResources().getIdentifier(ev, "raw", getPackageName());
            Uri soundUri = resId != 0
                ? Uri.parse("android.resource://" + getPackageName() + "/raw/" + ev)
                : null;
            NotificationChannel ch = new NotificationChannel("heetlak_" + ev, ev, NotificationManager.IMPORTANCE_DEFAULT);
            ch.setDescription("HEETLAK " + ev);
            if (soundUri != null) ch.setSound(soundUri, attrs);
            ch.enableVibration(true);
            nm.createNotificationChannel(ch);
        }
        // A high-importance urgent channel
        NotificationChannel urgent = new NotificationChannel("heetlak_urgent", "Urgent", NotificationManager.IMPORTANCE_HIGH);
        urgent.setSound(Uri.parse("android.resource://" + getPackageName() + "/raw/urgent_alert"), attrs);
        urgent.enableVibration(true);
        nm.createNotificationChannel(urgent);
    }
}
