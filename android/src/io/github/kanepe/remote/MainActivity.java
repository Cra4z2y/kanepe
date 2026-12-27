package io.github.kanepe.remote;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.Set;

/** Ağdaki Kanepe'yi bulur ve kumanda arayüzünü gösterir. */
public class MainActivity extends Activity {
    private static final int DISCOVERY_PORT = 8766;

    private SharedPreferences prefs;
    private WebView web;
    private FrameLayout root;
    private LinearLayout finder;
    private TextView status;
    private String host;           // "192.168.1.5:8765"
    private boolean loaded, failed, searching;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        prefs = getSharedPreferences("kanepe", MODE_PRIVATE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#16302F"));
        root.setOnApplyWindowInsetsListener((v, in) -> {
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
                v.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            }
            v.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(),
                    in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
            return in.consumeSystemWindowInsets();
        });
        root.addView(web = buildWeb());
        root.addView(finder = buildFinder());
        setContentView(root);

        host = prefs.getString("host", null);
        if (host != null) load(host); else search();
    }

    private WebView buildWeb() {
        WebView w = new WebView(this);
        w.setBackgroundColor(Color.parseColor("#16302F"));
        w.setVisibility(View.GONE);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        w.addJavascriptInterface(new Object() {
            /** Sayfa rengi değişince durum ve gezinme çubukları da uysun. */
            @JavascriptInterface
            public void color(String hex) { runOnUiThread(() -> paint(hex)); }
        }, "KanepeApp");
        w.setWebChromeClient(new WebChromeClient());
        w.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                return !(host != null && host.equals(u.getAuthority())); // yalnızca PC'nin sayfası
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (!r.isForMainFrame()) return;
                failed = true;
                search(); // PC'nin adresi değişmiş olabilir
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                if (failed) return;
                loaded = true;
                prefs.edit().putString("host", host).apply();
                finder.setVisibility(View.GONE);
                web.setVisibility(View.VISIBLE);
            }
        });
        return w;
    }

    private LinearLayout buildFinder() {
        int pad = dp(28);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_VERTICAL);
        box.setPadding(pad, pad, pad, pad);

        TextView title = new TextView(this);
        title.setText("Kanepe");
        title.setTextSize(44);
        title.setTextColor(Color.WHITE);
        title.setTypeface(android.graphics.Typeface.create("sans-serif-condensed", android.graphics.Typeface.BOLD));
        box.addView(title);

        status = new TextView(this);
        status.setTextSize(18);
        status.setTextColor(Color.WHITE);
        status.setPadding(0, dp(8), 0, dp(24));
        box.addView(status);

        Button again = new Button(this);
        again.setText("Yeniden ara");
        again.setAllCaps(false);
        again.setOnClickListener(v -> search());
        box.addView(again);

        Button manual = new Button(this);
        manual.setText("Adresi elle yaz");
        manual.setAllCaps(false);
        manual.setOnClickListener(v -> askAddress());
        box.addView(manual);
        return box;
    }

    private void askAddress() {
        EditText in = new EditText(this);
        in.setHint("192.168.1.5:8765");
        in.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        if (host != null) in.setText(host);
        new AlertDialog.Builder(this).setTitle("Televizyonda yazan adres").setView(in)
                .setPositiveButton("Bağlan", (d, w) -> {
                    String a = in.getText().toString().trim().replaceFirst("^https?://", "").replaceFirst("/.*$", "");
                    if (a.isEmpty()) return;
                    load(a.contains(":") ? a : a + ":8765");
                })
                .setNegativeButton("Vazgeç", null).show();
    }

    private void load(String address) {
        host = address;
        loaded = false;
        failed = false;
        status.setText(address + " adresine bağlanılıyor…");
        web.loadUrl("http://" + address + "/remote/");
    }

    private void search() {
        paint("#16302F");
        loaded = false;
        web.setVisibility(View.GONE);
        finder.setVisibility(View.VISIBLE);
        if (searching) return;
        searching = true;
        status.setText("Bilgisayar aranıyor…");
        new Thread(() -> {
            String found = discover();
            runOnUiThread(() -> {
                searching = false;
                if (isDestroyed() || loaded) return;
                if (found != null) load(found);
                else status.setText("Bilgisayar bulunamadı. Kanepe açık mı, telefon aynı ağda mı? "
                        + "İlk açılışta Windows güvenlik duvarında izin vermen gerekebilir.");
            });
        }).start();
    }

    private static String discover() {
        try (DatagramSocket s = new DatagramSocket()) {
            s.setBroadcast(true);
            s.setSoTimeout(700);
            byte[] ask = "KANEPE?".getBytes(StandardCharsets.UTF_8);
            Set<InetAddress> targets = new LinkedHashSet<>();
            targets.add(InetAddress.getByName("255.255.255.255"));
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!n.isUp() || n.isLoopback()) continue;
                for (InterfaceAddress a : n.getInterfaceAddresses()) if (a.getBroadcast() != null) targets.add(a.getBroadcast());
            }
            for (int i = 0; i < 6; i++) {
                for (InetAddress t : targets) {
                    try { s.send(new DatagramPacket(ask, ask.length, t, DISCOVERY_PORT)); } catch (Exception ignored) { }
                }
                try {
                    DatagramPacket p = new DatagramPacket(new byte[1024], 1024);
                    s.receive(p);
                    JSONObject o = new JSONObject(new String(p.getData(), 0, p.getLength(), StandardCharsets.UTF_8));
                    if (o.optInt("kanepe") == 1) return p.getAddress().getHostAddress() + ":" + o.getInt("port");
                } catch (SocketTimeoutException ignored) { }
            }
        } catch (Exception ignored) { }
        return null;
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        int c = e.getKeyCode();
        if (loaded && (c == KeyEvent.KEYCODE_VOLUME_UP || c == KeyEvent.KEYCODE_VOLUME_DOWN)) {
            if (e.getAction() == KeyEvent.ACTION_DOWN) {
                web.evaluateJavascript("window.kanepeKey&&kanepeKey('" + (c == KeyEvent.KEYCODE_VOLUME_UP ? "volup" : "voldown") + "')", null);
            }
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    @SuppressWarnings("deprecation")
    private void paint(String hex) {
        int c;
        try { c = Color.parseColor(hex); } catch (IllegalArgumentException e) { return; }
        root.setBackgroundColor(c);
        web.setBackgroundColor(c);
        getWindow().setStatusBarColor(c);      // Android 15+ bunları yok sayar, orada kök renk görünür
        getWindow().setNavigationBarColor(c);
    }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
}
