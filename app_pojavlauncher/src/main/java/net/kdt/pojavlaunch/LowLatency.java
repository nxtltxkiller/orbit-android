package net.kdt.pojavlaunch;

import android.app.Activity;
import android.content.Context;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.view.Display;
import android.view.Window;
import android.view.WindowManager;

import net.kdt.pojavlaunch.prefs.LauncherPreferences;

/**
 * Orbit low-latency mode, for the game screen only:
 *  - keeps Wi-Fi out of power save while playing (Android 10+ low-latency lock; older phones get the
 *    high-performance lock), which removes the 20-100 ms ping spikes power save adds;
 *  - picks the display's highest refresh rate at the current resolution, so frames show sooner after a touch;
 *  - asks the display to skip image post-processing (Android 11+), which can add a frame of lag.
 * Nothing here touches game packets or timing.
 */
public final class LowLatency {
    private final Activity mActivity;
    private WifiManager.WifiLock mLock;

    public LowLatency(Activity activity) { mActivity = activity; }

    // ------------------------------------------------------------------ processor hints (Android 12+)
    // Android raises the clock only after it has seen a thread work hard for a while. A hint session says how long a frame may take
    // and how long the game's busiest thread worked, so the clock goes up before frames are late, and down again in menus.
    private android.os.Handler mHints; private android.os.HandlerThread mHintThread; private Object mSession; private int mTid; private long mCpu, mWall, mTarget;
    private void startHints() {
        if (!LauncherPreferences.PREF_PERF_HINT || Build.VERSION.SDK_INT < Build.VERSION_CODES.S || mHints != null) return;
        mTarget = (long) (1e9 / Math.max(30, OrbitTune.hz(mActivity)));
        mHintThread = new android.os.HandlerThread("Orbit hints"); mHintThread.start(); mHints = new android.os.Handler(mHintThread.getLooper()); mHints.post(this::hint);
    }
    private void stopHints() {
        if (mHints == null) return;
        android.os.Handler h = mHints; android.os.HandlerThread t = mHintThread; mHints = null; mHintThread = null;
        h.post(() -> { closeSession(); t.quitSafely(); });
    }
    @androidx.annotation.RequiresApi(Build.VERSION_CODES.S) private void closeSession() { if (mSession != null) ((android.os.PerformanceHintManager.Session) mSession).close(); mSession = null; mTid = 0; }
    @androidx.annotation.RequiresApi(Build.VERSION_CODES.S) private void hint() {
        android.os.Handler h = mHints; if (h == null) return;
        long next = 100;
        try {
            if (mSession == null) {
                mTid = busiest(); next = 3000;
                android.os.PerformanceHintManager m = mActivity.getSystemService(android.os.PerformanceHintManager.class);
                if (mTid == 0 || m == null) { h.postDelayed(this::hint, next); return; }
                mSession = m.createHintSession(new int[]{mTid}, mTarget); if (mSession == null) return;   // this phone does not support it
                mCpu = cpu(mTid); mWall = android.os.SystemClock.elapsedRealtimeNanos(); next = 100;
            } else {
                long c = cpu(mTid), w = android.os.SystemClock.elapsedRealtimeNanos(); if (c < 0) { closeSession(); h.postDelayed(this::hint, 3000); return; }
                double load = Math.min(1, (c - mCpu) / (double) Math.max(1, w - mWall)); mCpu = c; mWall = w;
                ((android.os.PerformanceHintManager.Session) mSession).reportActualWorkDuration(Math.max(1, (long) (mTarget * (load > .92 ? 1.25 : load))));   // a thread that never rests is late
            }
        } catch (Throwable t) { mSession = null; return; }
        h.postDelayed(this::hint, next);
    }
    /** The thread of this process that has used the most processor time: in the game that is the one that draws. */
    private static int busiest() {
        java.io.File[] all = new java.io.File("/proc/self/task").listFiles(); long most = 2_000_000_000L; int tid = 0;
        if (all != null) for (java.io.File f : all) try { int id = Integer.parseInt(f.getName()); long c = cpu(id); if (c > most) { most = c; tid = id; } } catch (NumberFormatException ignored) { }
        return tid;
    }
    /** Processor time of a thread in ns, -1 when it is gone. */
    private static long cpu(int tid) { try { String s = Tools.read("/proc/self/task/" + tid + "/schedstat"); return Long.parseLong(s.substring(0, s.indexOf(' '))); } catch (Exception e) { return -1; } }

    // ------------------------------------------------------------------ heat, for the Orbit Mobile mod: "how near to slowing down, 1 = there" and Android's word for it, every 5 seconds
    private android.os.HandlerThread mHeatThread; private android.os.Handler mHeat;
    private void startHeat() {
        if (mHeat != null) return;
        mHeatThread = new android.os.HandlerThread("Orbit heat", android.os.Process.THREAD_PRIORITY_BACKGROUND); mHeatThread.start(); mHeat = new android.os.Handler(mHeatThread.getLooper()); mHeat.post(this::heat);
    }
    private void stopHeat() { if (mHeat == null) return; mHeat.removeCallbacksAndMessages(null); mHeatThread.quit(); mHeat = null; mHeatThread = null; }
    private void heat() {
        android.os.Handler h = mHeat; if (h == null) return;
        try {
            android.os.PowerManager p = (android.os.PowerManager) mActivity.getSystemService(Context.POWER_SERVICE); float near = Float.NaN; int status = 0;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) near = p.getThermalHeadroom(10);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) status = p.getCurrentThermalStatus();
            else {   // older phones only tell how warm the battery is
                android.content.Intent b = mActivity.registerReceiver(null, new android.content.IntentFilter(android.content.Intent.ACTION_BATTERY_CHANGED)); int t = b == null ? 0 : b.getIntExtra(android.os.BatteryManager.EXTRA_TEMPERATURE, 0);
                status = t >= 470 ? 3 : t >= 440 ? 2 : t >= 410 ? 1 : 0;
            }
            Tools.write(OrbitTune.heatFile().getPath(), near + " " + status);
        } catch (Throwable notHere) { return; }
        h.postDelayed(this::heat, 5000);
    }

    /** Call once the game window exists (refresh rate and post-processing are window settings). */
    public void setupWindow() {
        if (!LauncherPreferences.PREF_LOW_LATENCY) return;
        Window w = mActivity.getWindow();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Display d = ((WindowManager) mActivity.getSystemService(Context.WINDOW_SERVICE)).getDefaultDisplay();
                Display.Mode cur = d.getMode(), best = cur;
                for (Display.Mode m : d.getSupportedModes())
                    if (m.getPhysicalWidth() == cur.getPhysicalWidth() && m.getPhysicalHeight() == cur.getPhysicalHeight()
                            && m.getRefreshRate() > best.getRefreshRate()) best = m;
                WindowManager.LayoutParams lp = w.getAttributes();
                lp.preferredDisplayModeId = best.getModeId();
                w.setAttributes(lp);
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) w.setPreferMinimalPostProcessing(true);
        } catch (Throwable ignored) { }
    }

    public void acquire() {
        startHints(); startHeat();
        if (!LauncherPreferences.PREF_LOW_LATENCY || mLock != null) return;
        try {
            WifiManager wm = (WifiManager) mActivity.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            int mode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
            mLock = wm.createWifiLock(mode, "Orbit:lowLatency");
            mLock.setReferenceCounted(false);
            mLock.acquire();
        } catch (Throwable ignored) { mLock = null; }
    }

    public void release() {
        stopHints(); stopHeat();
        try { if (mLock != null && mLock.isHeld()) mLock.release(); } catch (Throwable ignored) { }
        mLock = null;
    }
}
