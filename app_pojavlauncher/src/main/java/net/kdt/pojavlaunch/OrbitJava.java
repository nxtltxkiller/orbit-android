package net.kdt.pojavlaunch;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * How Java cleans up its memory. Left to itself it starts a round through all of the memory as soon as the long-lived part
 * passes a limit, and it puts that limit just above what the game always needs: a needless round every few seconds, each with
 * two hitches. (Measured on a PC, with 2 GB: 163 ms of pauses in half a minute before, 60 to 90 after.) No Android in here, so
 * it can be checked anywhere: java OrbitJava.java
 */
public final class OrbitJava {
    private OrbitJava() {}
    /** What to add. Nothing for old Java, which does not know these words and would not start, or when someone chose a collector. */
    public static List<String> memory(int java, String arch, int heapMb, List<String> given) {
        for (String a : given) if (a != null && (a.contains("GC") || a.contains("InitiatingHeap") || a.contains("G1Heap"))) return new ArrayList<>();
        if (java < 11 || arch == null || !arch.contains("64")) return new ArrayList<>();   // the Java of 32-bit phones may be built without this collector
        int limit = Math.max(45, Math.min(65, 65000 / Math.max(1, heapMb)));   // the game needs some 450 MB for good
        return new ArrayList<>(Arrays.asList("-XX:+IgnoreUnrecognizedVMOptions",   // a phone's Java that does not know one of these starts all the same
                "-XX:+UseG1GC", "-XX:MaxGCPauseMillis=50", "-XX:+ParallelRefProcEnabled", "-XX:G1HeapRegionSize=" + (heapMb < 2048 ? 8 : 16) + "M",
                "-XX:-G1UseAdaptiveIHOP", "-XX:InitiatingHeapOccupancyPercent=" + limit,
                "-XX:+DisableExplicitGC",        // some mods ask for a full round: half a second on a phone
                "-XX:+PerfDisableSharedMem"));   // Java keeps notes in a file, and waits for the phone's storage to take them
    }

    private static void is(boolean ok, Object what) { if (!ok) throw new AssertionError(what); }
    public static void main(String[] a) {
        is(memory(8, "aarch64", 1024, new ArrayList<>()).isEmpty(), "Java 8 gets nothing"); is(memory(21, "arm/aarch32", 1024, new ArrayList<>()).isEmpty(), "32 bit gets nothing"); is(memory(21, "aarch64", 2048, Arrays.asList("-Dx=1", "-XX:+UseZGC")).isEmpty(), "their own choice stays");
        List<String> s = memory(21, "aarch64", 1024, Arrays.asList("-Dx=1")), b = memory(21, "aarch64", 3584, new ArrayList<>());
        is(s.contains("-XX:InitiatingHeapOccupancyPercent=63") && s.contains("-XX:G1HeapRegionSize=8M"), s); is(b.contains("-XX:InitiatingHeapOccupancyPercent=45") && b.contains("-XX:G1HeapRegionSize=16M"), b);
        System.out.println("ok " + String.join(" ", memory(21, "aarch64", a.length > 0 ? Integer.parseInt(a[0]) : 1536, new ArrayList<>())));
    }
}
