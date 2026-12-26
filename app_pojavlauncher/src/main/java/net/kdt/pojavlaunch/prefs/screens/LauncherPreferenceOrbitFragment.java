package net.kdt.pojavlaunch.prefs.screens;

import android.os.Bundle;
import android.widget.Toast;

import net.kdt.pojavlaunch.OrbitTune;
import net.kdt.pojavlaunch.R;

/** Orbit tools: one-tap Auto-Optimize for this phone, and Free up RAM. */
public class LauncherPreferenceOrbitFragment extends LauncherPreferenceFragment {
    @Override
    public void onCreatePreferences(Bundle b, String str) {
        addPreferencesFromResource(R.xml.pref_orbit);
        requirePreference("orbitOptimize").setOnPreferenceClickListener(p -> { Toast.makeText(requireContext(), OrbitTune.apply(requireContext(), "balanced"), Toast.LENGTH_LONG).show(); return true; });
        requirePreference("orbitFreeRam").setOnPreferenceClickListener(p -> { android.content.Context c = requireContext(); OrbitTune.freeRam(c, t -> Toast.makeText(c, t, Toast.LENGTH_LONG).show()); return true; });
        String[] names = {"Low end", "Mid range", "Upper mid range", "Flagship"};
        requirePreference("orbitDeviceInfo").setSummary(String.format(java.util.Locale.ROOT, "%s: %d MB memory, %d cores, %.0f Hz", names[OrbitTune.tier(requireContext())], OrbitTune.totalMb(requireContext()), Runtime.getRuntime().availableProcessors(), OrbitTune.hz(requireContext())));
    }
}
