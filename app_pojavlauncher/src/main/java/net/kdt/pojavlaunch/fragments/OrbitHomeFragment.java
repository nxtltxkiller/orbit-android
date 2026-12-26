package net.kdt.pojavlaunch.fragments;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Rect;
import android.os.Bundle;
import android.util.Base64;
import android.util.Log;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.kdt.mcgui.ProgressLayout;
import com.kdt.mcgui.mcAccountSpinner;

import net.kdt.pojavlaunch.CustomControlsActivity;
import net.kdt.pojavlaunch.LauncherActivity;
import net.kdt.pojavlaunch.OrbitTune;
import net.kdt.pojavlaunch.OrbitUpdater;
import net.kdt.pojavlaunch.PojavApplication;
import net.kdt.pojavlaunch.PojavProfile;
import net.kdt.pojavlaunch.R;
import net.kdt.pojavlaunch.Tools;
import net.kdt.pojavlaunch.extra.ExtraConstants;
import net.kdt.pojavlaunch.extra.ExtraCore;
import net.kdt.pojavlaunch.prefs.LauncherPreferences;
import net.kdt.pojavlaunch.prefs.screens.LauncherPreferenceFragment;
import net.kdt.pojavlaunch.progresskeeper.ProgressKeeper;
import net.kdt.pojavlaunch.progresskeeper.ProgressListener;
import net.kdt.pojavlaunch.value.MinecraftAccount;
import net.kdt.pojavlaunch.value.launcherprofiles.LauncherProfiles;
import net.kdt.pojavlaunch.value.launcherprofiles.MinecraftProfile;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * Orbit's main screen, the same look as Orbit on Windows: the page in assets/orbit, shown by Android's own web view and served
 * from a made-up address that never leaves the phone. The page asks for things through Bridge; nothing else is reachable.
 * A phone without a usable web view gets the plain menu (MainMenuFragment) instead.
 */
public class OrbitHomeFragment extends MainMenuFragment {
    private static final String TAG = "OrbitHome", HOST = "orbit.local", HOME = "https://" + HOST + "/index.html";
    private static final Map<String, JSONObject> sModCache = new ConcurrentHashMap<>();
    private WebView mWeb;
    private final Map<String, JSONObject> mTasks = Collections.synchronizedMap(new LinkedHashMap<>());
    private final List<Runnable> mUnlisten = new ArrayList<>();

    public boolean isWeb() { return mWeb != null; }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Nullable @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle saved) {
        try {
            mWeb = new WebView(requireContext());
            WebSettings s = mWeb.getSettings();
            s.setJavaScriptEnabled(true);
            s.setAllowFileAccess(false); s.setAllowContentAccess(false);
            s.setTextZoom(100);   // the layout is made for its own sizes; Android's font size would push the buttons off the screen
            mWeb.setBackgroundColor(0xFF06070A);
            mWeb.setOverScrollMode(View.OVER_SCROLL_NEVER);
            mWeb.addJavascriptInterface(new Bridge(), "OrbitApp");
            mWeb.setWebViewClient(new Client());
            mWeb.loadUrl(HOME);
            return mWeb;
        } catch (Throwable t) {   // no web view on this phone, or it is being updated right now
            Log.w(TAG, "plain menu instead", t);
            mWeb = null;
            return super.onCreateView(inflater, container, saved);
        }
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle saved) {
        if (mWeb == null) { super.onViewCreated(view, saved); return; }
        for (String key : new String[]{ProgressLayout.DOWNLOAD_MINECRAFT, ProgressLayout.UNPACK_RUNTIME, ProgressLayout.INSTALL_MODPACK, ProgressLayout.AUTHENTICATE_MICROSOFT, ProgressLayout.DOWNLOAD_VERSION_LIST, OrbitUpdater.KEY}) {
            Watch w = new Watch(key);
            ProgressKeeper.addListener(key, w);
            mUnlisten.add(() -> ProgressKeeper.removeListener(key, w));
        }
        OrbitUpdater.checkOnLaunch(requireActivity());
    }

    @Override
    public void onDestroyView() {
        for (Runnable r : mUnlisten) r.run();
        mUnlisten.clear();
        if (mWeb != null) { mWeb.removeJavascriptInterface("OrbitApp"); mWeb.destroy(); mWeb = null; }
        super.onDestroyView();
    }

    @Override
    public void onResume() {
        if (mWeb == null) { super.onResume(); return; }
        resumeOnly();
        mWeb.onResume();
        sendState();
    }

    @Override public void onPause() { if (mWeb != null) mWeb.onPause(); super.onPause(); }

    /** Android's back button: the page closes what is open first; `leave` runs when there is nothing left to close. */
    public void back(Runnable leave) {
        if (mWeb == null) { leave.run(); return; }
        mWeb.evaluateJavascript("window.orbitBack?orbitBack():false", v -> { if (!"true".equals(v)) leave.run(); });
    }

    // ------------------------------------------------------------------ to the page
    private void send(String name, Object data) {
        Tools.runOnUiThread(() -> { if (mWeb != null) mWeb.evaluateJavascript("window.orbitEvent&&orbitEvent(" + JSONObject.quote(name) + "," + js(data) + ")", null); });
    }
    /** JSON is JavaScript except for two line separators. */
    private static String js(Object data) { return (data instanceof String ? JSONObject.quote((String) data) : String.valueOf(data)).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029"); }
    private void toast(String text) { send("toast", text); }
    /** Something changed on this side (an account, an instance): the page draws itself anew. */
    public void sendState() { PojavApplication.sExecutorService.execute(() -> { JSONObject s = state(); if (s != null) send("state", s); }); }

    private final class Watch implements ProgressListener {
        private final String key;
        Watch(String key) { this.key = key; }
        private void put(int pct, String text) { try { mTasks.put(key, new JSONObject().put("pct", pct).put("text", text)); } catch (JSONException ignored) { } send("tasks", new JSONArray(new ArrayList<>(mTasks.values()))); }
        @Override public void onProgressStarted() { put(-1, ""); }
        @Override public void onProgressUpdated(int progress, int resid, Object... va) {
            String text = "";
            try { if (resid != -1) text = getString(resid, va); else if (va != null && va.length > 0 && va[0] != null) text = String.valueOf(va[0]); } catch (IllegalStateException notAttached) { return; }
            put(progress, text);
        }
        @Override public void onProgressEnded() { if (mTasks.remove(key) != null) send("tasks", new JSONArray(new ArrayList<>(mTasks.values()))); }
    }

    // ------------------------------------------------------------------ what the page shows
    private static final Pattern FABRIC = Pattern.compile("(fabric|quilt)-loader-[^-]+-(.+)"), PLAIN = Pattern.compile("^(\\d+\\.\\d+(?:\\.\\d+)?)");
    private static JSONObject instance(String key, MinecraftProfile p) throws JSONException {
        String id = p.lastVersionId == null ? "" : p.lastVersionId, mc = "", loader = "";
        Matcher f = FABRIC.matcher(id), v = PLAIN.matcher(id);
        if (f.matches()) { mc = f.group(2); loader = f.group(1).equals("fabric") ? "Fabric" : "Quilt"; }
        else if (v.find()) { mc = v.group(1); String low = id.toLowerCase(Locale.ROOT); loader = low.contains("neoforge") ? "NeoForge" : low.contains("forge") ? "Forge" : low.contains("optifine") ? "OptiFine" : ""; }
        String version = MinecraftProfile.LATEST_RELEASE.equals(id) ? "Newest Minecraft" : MinecraftProfile.LATEST_SNAPSHOT.equals(id) ? "Newest snapshot" : mc.isEmpty() ? id : "Minecraft " + mc;
        String[] jars = new File(Tools.getGameDirPath(p), "mods").list((d, n) -> n.endsWith(".jar"));
        return new JSONObject().put("key", key).put("name", Tools.isValidString(p.name) ? p.name : "Unnamed").put("version", loader.isEmpty() ? version : version + " · " + loader).put("mc", mc).put("fabric", loader.equals("Fabric")).put("mods", loader.isEmpty() || jars == null ? 0 : jars.length);
    }

    private JSONObject state() {
        android.content.Context c = getContext();
        if (c == null) return null;
        try {
            LauncherProfiles.load();
            String now = LauncherPreferences.DEFAULT_PREF.getString(LauncherPreferences.PREF_KEY_CURRENT_PROFILE, "");
            Map<String, MinecraftProfile> all = LauncherProfiles.mainProfileJson.profiles;
            if (!all.containsKey(now) && !all.isEmpty()) { now = all.keySet().iterator().next(); LauncherPreferences.DEFAULT_PREF.edit().putString(LauncherPreferences.PREF_KEY_CURRENT_PROFILE, now).apply(); }
            JSONArray instances = new JSONArray();
            for (Map.Entry<String, MinecraftProfile> e : all.entrySet()) instances.put(instance(e.getKey(), e.getValue()));
            JSONArray accounts = new JSONArray(); List<MinecraftAccount> people = PojavProfile.getAllProfiles(); String me = PojavProfile.getCurrentProfileName(c); boolean there = false;
            for (MinecraftAccount a : people) there |= a.username.equals(me);
            if (!there && !people.isEmpty()) { me = people.get(0).username; String first = me; ui(() -> ((mcAccountSpinner) requireActivity().findViewById(R.id.account_spinner)).pick(first)); }
            for (MinecraftAccount a : people) accounts.put(new JSONObject().put("name", a.username).put("online", !a.isLocal()).put("on", a.username.equals(me)));
            MinecraftProfile p = all.get(now); File dir = p == null ? new File(Tools.DIR_GAME_NEW) : Tools.getGameDirPath(p);
            Tools.RenderersList r = Tools.getCompatibleRenderers(c); JSONArray renderers = new JSONArray(); String mine = p != null && r.rendererIds.contains(p.pojavRendererName) ? p.pojavRendererName : "opengles_mobileglues", mineName = "MobileGlues";
            for (int i = 0; i < r.rendererIds.size(); i++) { String id = r.rendererIds.get(i), n = rendererName(id, r.rendererDisplayNames[i]); if (id.equals(mine)) mineName = n; renderers.put(new JSONObject().put("id", id).put("name", n).put("info", rendererInfo(id))); }
            JSONArray layouts = new JSONArray(); String[] files = new File(Tools.CTRLMAP_PATH).list((d, n) -> n.endsWith(".json")); String layout = new File(LauncherPreferences.PREF_DEFAULTCTRL_PATH).getName();
            if (files != null) for (String f : files) layouts.put(new JSONObject().put("file", f).put("name", f.equals("orbit_simple.json") ? "Simple" : f.equals("orbit_wasd.json") ? "All buttons, WASD" : f.equals("default.json") ? "All buttons, stick" : f.substring(0, f.length() - 5)));
            return new JSONObject().put("version", getString(R.string.orbit_version)).put("current", now).put("instances", instances).put("accounts", accounts).put("device", OrbitTune.device(c)).put("prefs", OrbitTune.prefs())
                    .put("options", new JSONObject(OrbitTune.read(new File(dir, "options.txt"), ':'))).put("mobile", new JSONObject(OrbitTune.read(OrbitTune.mobileFile(dir), '=')))
                    .put("renderers", renderers).put("rendererId", mine).put("renderer", mineName).put("layouts", layouts).put("layout", layout).put("last", OrbitTune.lastGame());
        } catch (Exception e) { Log.e(TAG, "state", e); return null; }
    }
    private static String rendererName(String id, String or) { switch (id) { case "opengles_mobileglues": return "MobileGlues"; case "opengles2": return "Krypton Wrapper"; case "opengles3_ltw": return "LTW"; case "opengles3_desktopgl_zink_kopper": return "Kopper Zink"; case "vulkan_zink": return "Zink"; default: return or; } }
    private static String rendererInfo(String id) { switch (id) { case "opengles_mobileglues": return "Fast, and right for most phones"; case "opengles2": return "Fast. Try it on older phones, or if the picture is wrong"; case "opengles3_ltw": return "Minecraft 1.17 and newer"; case "opengles3_desktopgl_zink_kopper": return "Through Vulkan. For Snapdragon phones"; case "vulkan_zink": return "Through Vulkan, slow"; default: return ""; } }
    private static MinecraftProfile profile() { LauncherProfiles.load(); return LauncherProfiles.mainProfileJson.profiles.get(LauncherPreferences.DEFAULT_PREF.getString(LauncherPreferences.PREF_KEY_CURRENT_PROFILE, "")); }
    private static File gameDir() { MinecraftProfile p = profile(); return p == null ? new File(Tools.DIR_GAME_NEW) : Tools.getGameDirPath(p); }
    private static File modsDir() { return new File(gameDir(), "mods"); }

    private static JSONObject mod(File f) {
        String key = f.getAbsolutePath().replace(".disabled", "") + f.length();
        JSONObject had = sModCache.get(key);
        try {
            if (had == null) {
                had = new JSONObject().put("id", "").put("name", f.getName().replaceAll("\\.jar(\\.disabled)?$", "")).put("version", "").put("about", "");
                try (ZipFile z = new ZipFile(f)) {
                    ZipEntry e = z.getEntry("fabric.mod.json");
                    if (e != null) {
                        JSONObject j = new JSONObject(Tools.read(z.getInputStream(e)));
                        had.put("id", j.optString("id")).put("name", j.optString("name", had.getString("name"))).put("version", j.optString("version")).put("about", j.optString("description"));
                        Object ic = j.opt("icon"); if (ic instanceof JSONObject && ((JSONObject) ic).keys().hasNext()) ic = ((JSONObject) ic).opt(((JSONObject) ic).keys().next());
                        ZipEntry ie = ic instanceof String ? z.getEntry(((String) ic).replaceFirst("^\\./", "")) : null;
                        if (ie != null && ie.getSize() < 600_000) had.put("icon", small(z.getInputStream(ie)));
                    }
                } catch (Exception unreadable) { Log.i(TAG, f.getName() + ": " + unreadable); }
                sModCache.put(key, had);
            }
            JSONObject m = new JSONObject(had.toString());
            return m.put("file", f.getName()).put("on", f.getName().endsWith(".jar"));
        } catch (JSONException e) { return new JSONObject(); }
    }
    /** An icon as a 92 px data address: 60 full-size ones would be megabytes. */
    private static String small(InputStream in) throws IOException {
        byte[] b = all(in); BitmapFactory.Options o = new BitmapFactory.Options(); o.inJustDecodeBounds = true; BitmapFactory.decodeByteArray(b, 0, b.length, o);
        if (o.outWidth <= 0) return "";
        o.inJustDecodeBounds = false; o.inSampleSize = Math.max(1, Integer.highestOneBit(Math.max(1, o.outWidth / 92)));
        Bitmap i = BitmapFactory.decodeByteArray(b, 0, b.length, o); if (i == null) return "";
        Bitmap s = i.getWidth() > 92 ? Bitmap.createScaledBitmap(i, 92, 92 * i.getHeight() / i.getWidth(), true) : i;
        ByteArrayOutputStream out = new ByteArrayOutputStream(); s.compress(Bitmap.CompressFormat.PNG, 100, out);
        return "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
    }
    private static byte[] all(InputStream in) throws IOException { try (InputStream i = in) { ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[16384]; int n; while ((n = i.read(b)) > 0) o.write(b, 0, n); return o.toByteArray(); } }

    // ------------------------------------------------------------------ what the page may ask for (called on the web view's own thread)
    private void ui(Runnable r) { Tools.runOnUiThread(() -> { if (isAdded() && mWeb != null) r.run(); }); }
    /** A bare file name of a mod, nothing that could lead out of the folder. */
    private static boolean plain(String n) { return n != null && n.matches("[^/\\\\\\x00]+\\.jar(\\.disabled)?") && !n.startsWith("."); }

    @SuppressWarnings("unused")
    private final class Bridge {
        @JavascriptInterface public String state() { return String.valueOf(OrbitHomeFragment.this.state()); }
        @JavascriptInterface public String tasks() { return new JSONArray(new ArrayList<>(mTasks.values())).toString(); }
        @JavascriptInterface public void ready() { }
        @JavascriptInterface public void play(boolean sodium) { ui(OrbitHomeFragment.this::play); }
        @JavascriptInterface public void select(String key) { LauncherProfiles.load(); if (LauncherProfiles.mainProfileJson.profiles.containsKey(key)) { LauncherPreferences.DEFAULT_PREF.edit().putString(LauncherPreferences.PREF_KEY_CURRENT_PROFILE, key).commit(); sendState(); } }
        @JavascriptInterface public void editInstance() { ui(() -> Tools.swapFragment(requireActivity(), ProfileEditorFragment.class, ProfileEditorFragment.TAG, null)); }
        @JavascriptInterface public void newInstance() { ui(() -> Tools.swapFragment(requireActivity(), ProfileTypeSelectFragment.class, ProfileTypeSelectFragment.TAG, null)); }
        @JavascriptInterface public void getPack() { ui(OrbitHomeFragment.this::getOrbitPack); }
        @JavascriptInterface public void importOther() { ui(() -> mImportPicker.launch(null)); }
        @JavascriptInterface public void addAccount() { ui(() -> Tools.swapFragment(requireActivity(), SelectAuthFragment.class, SelectAuthFragment.TAG, null)); }
        @JavascriptInterface public void selectAccount(String name) { ui(() -> { mcAccountSpinner s = requireActivity().findViewById(R.id.account_spinner); s.pick(name); sendState(); }); }
        @JavascriptInterface public void removeAccount(String name) { ui(() -> { mcAccountSpinner s = requireActivity().findViewById(R.id.account_spinner); s.remove(name); sendState(); }); }
        @JavascriptInterface public void editControls() { ui(() -> startActivity(new Intent(requireContext(), CustomControlsActivity.class))); }
        @JavascriptInterface public void gamepad() { ui(() -> Tools.swapFragment(requireActivity(), GamepadMapperFragment.class, GamepadMapperFragment.TAG, null)); }
        @JavascriptInterface public void settings() { ui(() -> Tools.swapFragment(requireActivity(), LauncherPreferenceFragment.class, LauncherActivity.SETTING_FRAGMENT_TAG, null)); }
        @JavascriptInterface public void update() { ui(() -> OrbitUpdater.check(requireActivity(), true)); }
        @JavascriptInterface public void files() { ui(OrbitHomeFragment.this::openGameFolder); }
        @JavascriptInterface public void installJar() { ui(OrbitHomeFragment.this::installJarFile); }
        @JavascriptInterface public void shareLog() { ui(() -> Tools.shareLog(requireContext())); }
        @JavascriptInterface public void open(String url) { if (url != null && (url.startsWith("https://orbitmc.netlify.app") || url.startsWith("https://github.com/nxtltxkiller/"))) ui(() -> Tools.openURL(requireActivity(), url)); }
        @JavascriptInterface public void setPref(String key, String json) { android.content.Context c = getContext(); if (c != null) OrbitTune.setPref(c, key, json); }
        @JavascriptInterface public void setOption(String key, String value) { if (OrbitTune.OPTIONS.contains(key) && value.matches("[\\w.\"-]{1,24}")) OrbitTune.write(new File(gameDir(), "options.txt"), ':', Collections.singletonMap(key, value)); }
        @JavascriptInterface public void setMobile(String key, String value) { if (OrbitTune.MOBILE.contains(key) && value.matches("[\\w.-]{1,12}")) OrbitTune.write(OrbitTune.mobileFile(gameDir()), '=', Collections.singletonMap(key, value)); }
        @JavascriptInterface public void setLayout(String file) { if (file.matches("[^/\\\\]+\\.json") && new File(Tools.CTRLMAP_PATH, file).isFile()) { LauncherPreferences.DEFAULT_PREF.edit().putString("defaultCtrl", Tools.CTRLMAP_PATH + "/" + file).commit(); LauncherPreferences.PREF_DEFAULTCTRL_PATH = Tools.CTRLMAP_PATH + "/" + file; } }
        @JavascriptInterface public void setRenderer(String id) { MinecraftProfile p = profile(); android.content.Context c = getContext(); if (p != null && c != null && Tools.checkRendererCompatible(c, id)) { p.pojavRendererName = id; LauncherProfiles.write(); } }
        @JavascriptInterface public String optimize(String how) { android.content.Context c = getContext(); try { return c == null ? "null" : new JSONObject().put("text", OrbitTune.apply(c, how)).put("state", OrbitHomeFragment.this.state()).toString(); } catch (JSONException e) { return "null"; } }
        @JavascriptInterface public boolean plainKeys() { return OrbitTune.plainKeys(gameDir()); }
        @JavascriptInterface public void freeRam() { android.content.Context c = getContext(); if (c != null) OrbitTune.freeRam(c, OrbitHomeFragment.this::toast); }
        @JavascriptInterface public void listMods() {
            PojavApplication.sExecutorService.execute(() -> {
                File[] files = modsDir().listFiles((d, n) -> plain(n)); List<JSONObject> l = new ArrayList<>();
                if (files != null) for (File f : files) l.add(mod(f));
                Collections.sort(l, (a, b) -> a.optString("name").compareToIgnoreCase(b.optString("name")));
                send("mods", new JSONArray(l));
            });
        }
        /** Returns the file's new name, or "" when Android would not rename it. */
        @JavascriptInterface public String setMod(String file, boolean on) {
            if (!plain(file)) return "";
            String to = on ? file.replaceAll("\\.disabled$", "") : file.endsWith(".disabled") ? file : file + ".disabled"; File d = modsDir();
            return to.equals(file) || (!new File(d, to).exists() && new File(d, file).renameTo(new File(d, to))) ? to : "";
        }
        @JavascriptInterface public boolean deleteMod(String file) { return plain(file) && new File(modsDir(), file).delete(); }
        @JavascriptInterface public void installMods(String id, String json) {
            File dir = modsDir();
            PojavApplication.sExecutorService.execute(() -> {
                String error = "";
                try {
                    JSONArray a = new JSONArray(json); List<File> got = new ArrayList<>(); List<String> names = new ArrayList<>();
                    for (int i = 0; i < a.length(); i++) {   // all of them first, so a broken download leaves the folder as it was
                        JSONObject o = a.getJSONObject(i); String url = o.getString("url"), name = o.getString("name");
                        if (!url.startsWith("https://cdn.modrinth.com/") || !plain(name) || !name.endsWith(".jar")) throw new IOException("Unexpected file from Modrinth");
                        File tmp = new File(Tools.DIR_CACHE, "mod-" + id.hashCode() + "-" + i); fetch(url, tmp);
                        if (!sha512(tmp).equalsIgnoreCase(o.getString("sha512"))) { tmp.delete(); throw new IOException(name + " arrived damaged. Try again."); }
                        got.add(tmp); names.add(name);
                    }
                    if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("The mods folder cannot be made");
                    for (int i = 0; i < got.size(); i++) { File to = new File(dir, names.get(i)); if (to.exists() || new File(dir, names.get(i) + ".disabled").exists()) { got.get(i).delete(); continue; } copy(got.get(i), to); got.get(i).delete(); }
                } catch (Exception e) { error = e.getMessage() == null ? "That did not work" : e.getMessage(); Log.w(TAG, "mods", e); }
                try { send("done", new JSONObject().put("id", id).put("error", error)); } catch (JSONException ignored) { }
            });
        }
    }
    private static void fetch(String url, File to) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection(); c.setConnectTimeout(12000); c.setReadTimeout(20000);
        if (c.getResponseCode() != 200) throw new IOException("The download answered " + c.getResponseCode());
        try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(to)) { byte[] b = new byte[65536]; int n; while ((n = in.read(b)) > 0) out.write(b, 0, n); }
    }
    private static void copy(File from, File to) throws IOException { File part = new File(to.getPath() + ".part"); try (InputStream in = new FileInputStream(from); FileOutputStream out = new FileOutputStream(part)) { byte[] b = new byte[65536]; int n; while ((n = in.read(b)) > 0) out.write(b, 0, n); } if (!part.renameTo(to)) { part.delete(); throw new IOException("The mod could not be saved"); } }
    private static String sha512(File f) throws Exception { MessageDigest d = MessageDigest.getInstance("SHA-512"); try (InputStream in = new FileInputStream(f)) { byte[] b = new byte[65536]; int n; while ((n = in.read(b)) > 0) d.update(b, 0, n); } StringBuilder s = new StringBuilder(); for (byte x : d.digest()) s.append(String.format("%02x", x)); return s.toString(); }

    // ------------------------------------------------------------------ the made-up address
    private final class Client extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return !HOST.equals(r.getUrl().getHost()); }   // this view never goes anywhere else
        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            if (!HOST.equals(r.getUrl().getHost())) return null;   // Modrinth: the page's own rules decide
            String path = r.getUrl().getPath() == null ? "" : r.getUrl().getPath().substring(1);
            try {
                if (path.equals("skin.png")) return answer("image/png", new ByteArrayInputStream(skin()));
                if (path.equals("face.png")) return answer("image/png", new ByteArrayInputStream(face(skin())));
                if (!path.matches("[\\w.-]+")) throw new IOException(path);
                return answer(path.endsWith(".html") ? "text/html" : path.endsWith(".js") ? "text/javascript" : path.endsWith(".css") ? "text/css" : path.endsWith(".png") ? "image/png" : path.endsWith(".woff2") ? "font/woff2" : "text/plain", v.getContext().getAssets().open("orbit/" + path));
            } catch (Exception e) { return new WebResourceResponse("text/plain", "utf-8", 404, "Not here", new HashMap<>(), new ByteArrayInputStream(new byte[0])); }
        }
        private WebResourceResponse answer(String type, InputStream in) { return new WebResourceResponse(type, type.startsWith("text") ? "utf-8" : null, in); }
        /** The picture ran out of memory or crashed: a new page instead of a white screen. */
        @Override public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) { Log.w(TAG, "web view died"); Tools.runOnUiThread(() -> { if (getActivity() != null) getActivity().recreate(); }); return true; }
    }

    /** The account's skin, kept for a day. Without one: Orbit's own. */
    private byte[] skin() throws IOException {
        android.content.Context c = getContext(); if (c == null) throw new IOException("closing");
        MinecraftAccount a = PojavProfile.getCurrentProfileContent(c, null);
        if (a != null && !a.isLocal() && a.profileId != null) {
            String id = a.profileId.replace("-", ""); File f = new File(Tools.DIR_CACHE, "orbit_skins/" + id + ".png");
            if (id.matches("[0-9a-fA-F]{32}")) try {
                if (System.currentTimeMillis() - f.lastModified() > 86_400_000L && Tools.isOnline(c)) {
                    File j = new File(Tools.DIR_CACHE, "orbit_skins/" + id + ".json"); if (j.getParentFile() != null) j.getParentFile().mkdirs();
                    fetch("https://sessionserver.mojang.com/session/minecraft/profile/" + id, j);
                    JSONArray props = new JSONObject(Tools.read(j)).getJSONArray("properties");
                    for (int i = 0; i < props.length(); i++) if ("textures".equals(props.getJSONObject(i).getString("name"))) {
                        String url = new JSONObject(new String(Base64.decode(props.getJSONObject(i).getString("value"), Base64.DEFAULT), StandardCharsets.UTF_8)).getJSONObject("textures").getJSONObject("SKIN").getString("url").replace("http://", "https://");
                        if (url.startsWith("https://textures.minecraft.net/")) { File t = new File(f.getPath() + ".new"); fetch(url, t); if (BitmapFactory.decodeFile(t.getPath()) != null) t.renameTo(f); else t.delete(); }
                    }
                }
            } catch (Exception e) { Log.i(TAG, "skin: " + e); }
            if (f.isFile()) return all(new FileInputStream(f));
        }
        return all(c.getAssets().open("orbit/steve.png"));
    }
    private static byte[] face(byte[] skin) {
        Bitmap s = BitmapFactory.decodeByteArray(skin, 0, skin.length), f = Bitmap.createBitmap(64, 64, Bitmap.Config.ARGB_8888); Canvas g = new Canvas(f); int u = s.getWidth() / 64;
        g.drawBitmap(s, new Rect(8 * u, 8 * u, 16 * u, 16 * u), new Rect(0, 0, 64, 64), null); g.drawBitmap(s, new Rect(40 * u, 8 * u, 48 * u, 16 * u), new Rect(0, 0, 64, 64), null);
        ByteArrayOutputStream o = new ByteArrayOutputStream(); f.compress(Bitmap.CompressFormat.PNG, 100, o); return o.toByteArray();
    }
}
