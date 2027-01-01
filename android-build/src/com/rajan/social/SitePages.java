package com.rajan.social;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The pages that the app shows. A copy is built into the app, and newer versions are downloaded from
 * Social's own site, so that the app does not have to be installed again for them. The pages keep their
 * address inside the app, and with it the login, and they also open without a connection.
 * public/sw.js says which version the site has and which files belong to it.
 */
class SitePages {
    interface BuiltIn {
        InputStream open(String name) throws IOException;
    }

    private static final Pattern VERSION = Pattern.compile("CACHE_NAME = \"[a-z-]*v(\\d{1,6})\"");
    private static final Pattern FILES = Pattern.compile("APP_FILES = \\[(.*?)\\]", Pattern.DOTALL);
    private static final Pattern FILE = Pattern.compile("\"\\./([A-Za-z0-9_./-]+)(\\?[A-Za-z0-9=._-]*)?\"");
    private static final int MAX_FILE = 5 * 1024 * 1024;
    private static final int MAX_FILES = 200;

    private final BuiltIn builtIn;
    private final File folder;
    private final String site;
    private final int builtInVersion;
    // Read on WebView's threads.
    private volatile int open;

    /** The site's address ends in a slash. The folder holds only the downloaded versions. */
    SitePages(BuiltIn builtIn, File folder, String site) throws IOException {
        this.builtIn = builtIn;
        this.folder = folder;
        this.site = site;
        builtInVersion = version(text(builtIn.open("sw.js")));
        open = builtInVersion;
    }

    /** The newest version on this phone. */
    synchronized int newest() {
        int newest = builtInVersion;
        String[] names = folder.list();
        if (names != null) for (String name : names) {
            if (name.matches("\\d{1,6}")) newest = Math.max(newest, Integer.parseInt(name));
        }
        return newest;
    }

    /** The app's page is opened or loaded again: from now on all files come from the newest version. */
    synchronized void openNewest() {
        open = newest();
        File[] versions = folder.listFiles();
        if (versions != null) for (File old : versions) {
            if (!old.getName().equals(String.valueOf(open)) && !old.getName().equals("new")) delete(old);
        }
    }

    InputStream file(String name) throws IOException {
        int version = open;
        if (version != builtInVersion && safe(name)) {
            File file = new File(new File(folder, String.valueOf(version)), name);
            if (file.isFile()) return new FileInputStream(file);
        }
        // Files outside the site's list, such as the Hindi font, come with the app.
        return builtIn.open(name);
    }

    /**
     * Downloads the site's version if it is newer, and returns its number, or 0 when there is none.
     * A version counts only when all of its files have arrived.
     */
    int download() throws IOException {
        // The site may give out an older copy for ten minutes, unless it is asked in a new way.
        String fresh = "app=" + System.currentTimeMillis();
        byte[] list = get("sw.js?" + fresh);
        int version = version(new String(list, StandardCharsets.UTF_8));
        if (version <= newest()) return 0;

        Matcher files = FILES.matcher(new String(list, StandardCharsets.UTF_8));
        if (!files.find()) throw new IOException("No list of files");
        Set<String> names = new LinkedHashSet<>();
        for (Matcher file = FILE.matcher(files.group(1)); file.find(); ) names.add(file.group(1));
        if (!names.contains("index.html") || names.size() > MAX_FILES) throw new IOException("Not a list of Social's files");

        File fresher = new File(folder, "new");
        delete(fresher);
        for (String name : names) {
            if (!safe(name)) throw new IOException("Not a file name: " + name);
            byte[] data = get(name + "?" + fresh);
            // While the site is being updated, its files can be from two versions.
            if (name.equals("index.html") || name.equals("js/settings.js")) check(name, data, version);
            File file = new File(fresher, name);
            File parent = file.getParentFile();
            if (!parent.isDirectory() && !parent.mkdirs()) throw new IOException("No folder for " + name);
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(data);
                out.getFD().sync();
            }
        }
        synchronized (this) {
            File done = new File(folder, String.valueOf(version));
            delete(done);
            if (!fresher.renameTo(done)) throw new IOException("Could not keep version " + version);
        }
        return version;
    }

    private static void check(String name, byte[] data, int version) throws IOException {
        String text = new String(data, StandardCharsets.UTF_8);
        boolean same = name.equals("index.html") ? text.contains("js/app.js?v=social-v" + version + "\"")
            : text.contains("RAJAN_VERSION = 'v" + version + "'");
        if (!same) throw new IOException(name + " is not from version " + version);
        // Pages without this file were made before the app could show ads in them.
        if (name.equals("index.html") && !text.contains("js/ads.js")) {
            throw new IOException("Version " + version + " is not made for this app");
        }
    }

    private byte[] get(String name) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(site + name).openConnection();
        try {
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(30000);
            connection.setUseCaches(false);
            // Only Social's own site may fill the app.
            connection.setInstanceFollowRedirects(false);
            if (connection.getResponseCode() != 200) {
                throw new IOException(name + ": " + connection.getResponseCode());
            }
            return bytes(connection.getInputStream());
        } finally {
            connection.disconnect();
        }
    }

    private static boolean safe(String name) {
        return !name.contains("..") && !name.startsWith("/");
    }

    private static int version(String worker) throws IOException {
        Matcher found = VERSION.matcher(worker);
        if (!found.find()) throw new IOException("No version");
        return Integer.parseInt(found.group(1));
    }

    private static String text(InputStream in) throws IOException {
        return new String(bytes(in), StandardCharsets.UTF_8);
    }

    private static byte[] bytes(InputStream from) throws IOException {
        try (InputStream in = from) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            for (int n; (n = in.read(buffer)) != -1; ) {
                out.write(buffer, 0, n);
                if (out.size() > MAX_FILE) throw new IOException("Too big");
            }
            return out.toByteArray();
        }
    }

    private static void delete(File file) {
        File[] inside = file.listFiles();
        if (inside != null) for (File child : inside) delete(child);
        file.delete();
    }
}
