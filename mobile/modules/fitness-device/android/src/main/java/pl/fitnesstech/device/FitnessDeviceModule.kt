package pl.fitnesstech.device

import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.os.Bundle
import android.widget.TextView
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class PrivacyActivity : Activity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        title = "Fitness-Tech"
        setContentView(TextView(this).apply {
            textSize = 18f
            setPadding(48, 96, 48, 48)
            text = "Fitness-Tech · Health Connect\n\nPo Twojej zgodzie odczytujemy dzienną sumę kroków. Nie wysyłamy jej na serwer. Jeśli włączysz widżet, liczba kroków będzie widoczna na ekranie głównym. Wyłącz widżet w ustawieniach aplikacji, a dostęp do kroków cofnij w Health Connect."
        })
    }
}

class FitnessDeviceModule : Module() {
    override fun definition() = ModuleDefinition {
        Name("FitnessDevice")

        AsyncFunction("showClock") { start: Double, end: Double ->
            val context = requireNotNull(appContext.reactContext)
            val manager = requireNotNull(context.getSystemService(NotificationManager::class.java))
            val channel = "fitness-clock"
            val id = 3401
            if (start <= 0) {
                manager.cancel(id)
                return@AsyncFunction
            }
            manager.createNotificationChannel(NotificationChannel(channel, "Stoper", NotificationManager.IMPORTANCE_LOW))
            val intent = requireNotNull(context.packageManager.getLaunchIntentForPackage(context.packageName))
            val action = PendingIntent.getActivity(context, id, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            val rest = end > System.currentTimeMillis()
            val clock = Notification.Builder(context, channel)
                .setContentTitle(if (rest) "Fitness-Tech · Przerwa" else "Fitness-Tech · Trening")
                .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
                .setContentIntent(action)
                .setWhen(if (rest) end.toLong() else start.toLong())
                .setShowWhen(true)
                .setUsesChronometer(true)
                .setChronometerCountDown(rest)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setOnlyAlertOnce(true)
                .setOngoing(true)
                .setTimeoutAfter(if (rest) end.toLong() - System.currentTimeMillis() + 500 else 28800000L)
            manager.notify(id, clock.build())
        }
    }
}
