package net.kdt.pojavlaunch;

import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.os.Handler;
import android.os.Looper;
import android.view.WindowManager;

import net.kdt.pojavlaunch.prefs.LauncherPreferences;

import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/** What this device can do, the presets made for it, and the settings files the Tune page writes. */
public final class OrbitTune {
    private OrbitTune() { }
    public interface Say { void say(String text); }

    /** The settings the page may change, with what they are when nobody has touched them. */
    private static Map<String, Object> known() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("allocation", LauncherPreferences.PREF_RAM_ALLOCATION); m.put("resolutionRatio", Math.round(LauncherPreferences.PREF_SCALE_FACTOR * 100));
        m.put("sustainedPerformance", LauncherPreferences.PREF_SUSTAINED_PERFORMANCE); m.put("alternate_surface", LauncherPreferences.PREF_USE_ALTERNATE_SURFACE); m.put("force_vsync", LauncherPreferences.PREF_FORCE_VSYNC);
        m.put("lowLatency", LauncherPreferences.PREF_LOW_LATENCY); m.put("fastTouch", LauncherPreferences.PREF_FAST_TOUCH); m.put("perfHint", LauncherPreferences.PREF_PERF_HINT); m.put("bigCoreAffinity", LauncherPreferences.PREF_BIG_CORE_AFFINITY);
        m.put("snapTap", LauncherPreferences.PREF_SNAP_TAP); m.put("phoneHud", LauncherPreferences.PREF_PHONE_HUD); m.put("disableGestures", LauncherPreferences.PREF_DISABLE_GESTURES);
        m.put("buttonscale", Math.round(LauncherPreferences.PREF_BUTTONSIZE)); m.put("timeLongPressTrigger", LauncherPreferences.PREF_LONGPRESS_TRIGGER);
        m.put("enableGyro", LauncherPreferences.PREF_ENABLE_GYRO); m.put("gyroSensX", Math.round(LauncherPreferences.PREF_GYRO_SENS_X * 100)); m.put("gyroSensY", Math.round(LauncherPreferences.PREF_GYRO_SENS_Y * 100)); m.put("gyroDeadzone", LauncherPreferences.PREF_GYRO_DEADZONE);
        m.put("gyroSmoothing", LauncherPreferences.PREF_GYRO_SMOOTHING); m.put("gyroTouchToAim", LauncherPreferences.PREF_GYRO_TOUCH_TO_AIM); m.put("gyroFlickBoost", LauncherPreferences.PREF_GYRO_FLICK_BOOST);
        return m;
    }
    public static JSONObject prefs() { return new JSONObject(known()); }
    public static void setPref(Context c, String key, String json) {
        Object is = known().get(key), to;
        try { to = new JSONTokener(json).nextValue(); } catch (JSONException e) { return; }
        SharedPreferences.Editor e = LauncherPreferences.DEFAULT_PREF.edit();
        if (is instanceof Boolean && to instanceof Boolean) e.putBoolean(key, (Boolean) to); else if (is instanceof Integer && to instanceof Number) e.putInt(key, ((Number) to).intValue()); else return;
        e.commit(); LauncherPreferences.loadPreferences(c);
    }

    // ------------------------------------------------------------------ the device
    public static long totalMb(Context c) { return Tools.getTotalDeviceMemory(c); }
    public static float hz(Context c) {
        try {
            android.view.Display d = ((WindowManager) c.getSystemService(Context.WINDOW_SERVICE)).getDefaultDisplay(); float best = d.getRefreshRate();
            if (android.os.Build.VERSION.SDK_INT >= 23) for (android.view.Display.Mode m : d.getSupportedModes()) best = Math.max(best, m.getRefreshRate());
            return best;
        } catch (Throwable t) { return 60f; }
    }
    /** 3 = flagship (8 GB and 8 cores), 2 = upper mid range (6 GB), 1 = mid range (4 GB), 0 = low end. */
    public static int tier(Context c) { long mb = totalMb(c); return mb >= 7500 && Runtime.getRuntime().availableProcessors() >= 8 ? 3 : mb >= 5500 ? 2 : mb >= 3500 ? 1 : 0; }
    public static JSONObject device(Context c) throws JSONException { return new JSONObject().put("tier", tier(c)).put("ram", totalMb(c)).put("cores", Runtime.getRuntime().availableProcessors()).put("hz", hz(c)); }

    // ------------------------------------------------------------------ presets: one column per tier
    private static final int[][] RES = {{45, 60, 75, 85}, {60, 75, 90, 100}, {75, 90, 100, 100}}, CHUNKS = {{2, 3, 4, 5}, {4, 5, 7, 8}, {6, 8, 10, 12}};
    /** how: fps, balanced (also "auto") or quality. Writes the launcher's settings and those of every instance; returns what it did. */
    public static String apply(Context c, String how) {
        int t = tier(c), k = "fps".equals(how) ? 0 : "quality".equals(how) ? 2 : 1, res = RES[k][t], chunks = CHUNKS[k][t]; long total = totalMb(c);
        // Android and the renderer keep about 2.5 GB; Minecraft 1.21 wants at least 1 GB
        int ram = (int) Math.max(Math.min(1024, total / 2), Math.min(t >= 3 ? 3584 : 2560, (total - 2560) / 128 * 128)), hz = Math.round(hz(c)), goal = k == 2 || t < 2 ? Math.min(60, hz) : hz;
        LauncherPreferences.DEFAULT_PREF.edit().putInt("allocation", ram).putInt("resolutionRatio", res).putBoolean("sustainedPerformance", false).putBoolean("force_vsync", false).putBoolean("lowLatency", true).putBoolean("fastTouch", true).putBoolean("perfHint", true).commit();
        LauncherPreferences.loadPreferences(c);
        Map<String, String> o = new LinkedHashMap<>(), m = new LinkedHashMap<>();
        o.put("renderDistance", "" + chunks); o.put("simulationDistance", "5"); o.put("maxFps", "" + goal); o.put("enableVsync", "false"); o.put("graphicsMode", "0"); o.put("ao", k == 2 ? "true" : "false");
        o.put("particles", k == 2 ? "0" : k == 1 && t >= 2 ? "1" : "2"); o.put("entityShadows", "false"); o.put("biomeBlendRadius", "0"); o.put("renderClouds", k == 2 ? "\"fast\"" : "\"false\"");
        o.put("entityDistanceScaling", k == 0 ? "0.5" : k == 1 ? "0.75" : "1.0"); o.put("mipmapLevels", k == 2 ? "4" : "0"); o.put("chunkSectionFadeInTime", "0.0"); o.put("weatherRadius", k == 0 ? "3" : "5"); o.put("vignette", "false"); o.put("menuBackgroundBlurriness", "0"); o.put("improvedTransparency", "false"); o.put("cutoutLeaves", k == 2 ? "true" : "false"); o.put("maxAnisotropyBit", k == 2 ? "1" : "0"); o.put("textureFiltering", "0");
        m.put("goal", "" + goal); m.put("picture", "auto"); m.put("smallest", k == 0 ? "0.45" : k == 1 ? "0.6" : "0.75"); m.put("load", "true"); m.put("low-latency", "true");
        int n = 0;
        for (File d : gameDirs()) { if (write(new File(d, "options.txt"), ':', o)) n++; write(mobileFile(d), '=', m); }
        return String.format(Locale.ROOT, "Set: %.1f GB memory, %d%% resolution, %d chunks, %d FPS goal, in %d instance%s.", ram / 1024f, res, chunks, goal, n, n == 1 ? "" : "s");
    }

    // ------------------------------------------------------------------ settings files
    public static final Set<String> OPTIONS = new HashSet<>(Arrays.asList("renderDistance", "maxFps")), MOBILE = new HashSet<>(Arrays.asList("goal", "picture", "load", "low-latency", "smallest", "heat", "hud"));
    public static File mobileFile(File gameDir) { return new File(gameDir, "config/orbit-mobile.properties"); }
    private static List<File> gameDirs() {
        List<File> l = new ArrayList<>(); File main = new File(Tools.DIR_GAME_NEW); l.add(main);
        File[] more = new File(main, "custom_instances").listFiles(File::isDirectory); if (more != null) l.addAll(Arrays.asList(more));
        return l;
    }
    public static Map<String, String> read(File f, char sep) {
        Map<String, String> m = new LinkedHashMap<>();
        try { for (String l : Tools.read(f).split("\r?\n")) { int i = l.indexOf(sep); if (i > 0 && l.charAt(0) != '#') m.put(l.substring(0, i).trim(), l.substring(i + 1).trim()); } } catch (IOException | RuntimeException ignored) { }
        return m;
    }
    /** Changes only the given lines and leaves the rest of the file as it is. Written beside it first: a phone that dies in between keeps the old one. */
    public static synchronized boolean write(File f, char sep, Map<String, String> change) {
        try {
            List<String> lines = f.exists() ? new ArrayList<>(Arrays.asList(Tools.read(f).split("\r?\n"))) : new ArrayList<>(); Set<String> done = new HashSet<>();
            for (int i = 0; i < lines.size(); i++) { int c = lines.get(i).indexOf(sep); if (c <= 0) continue; String k = lines.get(i).substring(0, c).trim(); if (change.containsKey(k)) { lines.set(i, k + sep + change.get(k)); done.add(k); } }
            for (Map.Entry<String, String> e : change.entrySet()) if (!done.contains(e.getKey())) lines.add(e.getKey() + sep + e.getValue());
            File dir = f.getParentFile(), part = new File(f.getPath() + ".part"); if (dir != null) dir.mkdirs();
            Tools.write(part.getPath(), android.text.TextUtils.join("\n", lines) + "\n");
            return part.renameTo(f);
        } catch (IOException | RuntimeException e) { return false; }
    }

    // ------------------------------------------------------------------ keys
    /** Minecraft's own keys, which the on-screen buttons and a tap on the hotbar press. Sprint is on W: going forward is running. */
    private static final String[][] KEYS = {{"forward", "w"}, {"left", "a"}, {"back", "s"}, {"right", "d"}, {"jump", "space"}, {"sneak", "left.shift"}, {"sprint", "w"}, {"drop", "q"}, {"inventory", "e"}, {"chat", "t"}, {"playerlist", "tab"}, {"command", "slash"}, {"swapOffhand", "f"}, {"togglePerspective", "f5"},
            {"toggleGui", "f1"}, {"screenshot", "f2"}, {"fullscreen", "f11"}, {"advancements", "l"}, {"socialInteractions", "p"}, {"quickActions", "g"}, {"saveToolbarActivator", "c"}, {"loadToolbarActivator", "x"}, {"hotbar.1", "1"}, {"hotbar.2", "2"}, {"hotbar.3", "3"}, {"hotbar.4", "4"}, {"hotbar.5", "5"}, {"hotbar.6", "6"}, {"hotbar.7", "7"}, {"hotbar.8", "8"}, {"hotbar.9", "9"}};
    /** Puts Minecraft's own keys back and takes the keys away that mods want for themselves (zoom and free look keep theirs). */
    public static boolean plainKeys(File gameDir) {
        File f = new File(gameDir, "options.txt"); Map<String, String> is = read(f, ':'), to = new LinkedHashMap<>(); String w = is.get("key_key.forward"); if (is.isEmpty() || w != null && !w.startsWith("key.")) return false;   // Minecraft before 1.13 writes keys as numbers
        for (Map.Entry<String, String> e : is.entrySet()) if (e.getKey().startsWith("key_") && !e.getKey().startsWith("key_key.debug.") && !e.getValue().startsWith("key.mouse.") && !e.getKey().equals("key_zoomify.key.zoom") && !e.getKey().equals("key_freelook.key.activate") && !e.getValue().equals("key.keyboard.unknown")) to.put(e.getKey(), "key.keyboard.unknown");
        for (String[] k : KEYS) to.put("key_key." + k[0], "key.keyboard." + k[1]);
        to.put("key_key.attack", "key.mouse.left"); to.put("key_key.use", "key.mouse.right"); to.put("key_key.pickItem", "key.mouse.middle");
        return write(f, ':', to);
    }
    /** The first Orbit packs came with one player's own keys: slots 5 to 9, Drop and Off hand did nothing on a phone. Only that very set is put right. */
    public static void fixPackKeys(File gameDir) {
        Map<String, String> o = read(new File(gameDir, "options.txt"), ':');
        if ("key.keyboard.r".equals(o.get("key_key.hotbar.5")) && "key.keyboard.x".equals(o.get("key_key.hotbar.7")) && "key.keyboard.f".equals(o.get("key_key.hotbar.9")) && "key.keyboard.j".equals(o.get("key_key.drop"))) plainKeys(gameDir);
    }

    // ------------------------------------------------------------------ last game and heat
    public static File reportFile() { return new File(Tools.DIR_DATA, "orbit-last-game.json"); }
    public static File heatFile() { return new File(Tools.DIR_CACHE, "orbit-heat"); }
    public static JSONObject lastGame() { try { return new JSONObject(Tools.read(reportFile())); } catch (IOException | JSONException | RuntimeException e) { return null; } }

    // ------------------------------------------------------------------ memory
    /** Asks Android to stop other apps' background processes: never the app in front, system apps or Orbit. */
    public static void freeRam(Context c, Say say) {
        ActivityManager am = (ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE); PackageManager pm = c.getPackageManager(); long before = Tools.getFreeDeviceMemory(c); Set<String> apps = new HashSet<>();
        for (ResolveInfo r : pm.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)) apps.add(r.activityInfo.packageName);
        for (String p : apps) try { if (!p.equals(c.getPackageName()) && (pm.getApplicationInfo(p, 0).flags & ApplicationInfo.FLAG_SYSTEM) == 0) am.killBackgroundProcesses(p); } catch (Exception ignored) { }
        new Handler(Looper.getMainLooper()).postDelayed(() -> { long now = Tools.getFreeDeviceMemory(c); say.say(String.format(Locale.ROOT, "%d MB more free, %.1f GB in all.", Math.max(0, now - before), now / 1024f)); }, 1200);
    }
}
