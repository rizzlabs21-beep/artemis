package com.artemis.safety;

import android.Manifest;
import android.app.Activity;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.telephony.SmsManager;
import android.view.WindowManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Artemis Android shell. The Artemis UI is bundled in assets and served from a private https origin.
 * Native bridges: Android SpeechRecognizer (WebView has no Web Speech API), SMS sending with
 * sent/delivered reports, runtime permissions, keep-screen-on and the share sheet.
 */
public class MainActivity extends Activity {
    static final String HOST = "appassets.androidplatform.net";
    static final String ACTION_SENT = "com.artemis.safety.SMS_SENT";
    static final String ACTION_DELIVERED = "com.artemis.safety.SMS_DELIVERED";
    static final int REQ_WEB = 11, REQ_GEO = 12, REQ_SPEECH = 13, REQ_SMS_SEND = 14, REQ_NAMED_BASE = 100;

    WebView web;
    final Handler ui = new Handler(Looper.getMainLooper());
    SpeechRecognizer sr;
    Object[] pendingSpeech;
    boolean musicMuted = false;
    PermissionRequest pendingWebPerm;
    GeolocationPermissions.Callback geoCb;
    String geoOrigin;
    Object[] pendingSms;
    final Map<Integer, String> namedReqs = new HashMap<>();
    int nextReq = REQ_NAMED_BASE;
    int piCounter = 1;

    final BroadcastReceiver smsReceiver = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) {
            try {
                JSONObject o = new JSONObject();
                o.put("id", i.getStringExtra("id"));
                o.put("number", i.getStringExtra("number"));
                if (ACTION_SENT.equals(i.getAction())) {
                    int rc = getResultCode();
                    o.put("status", rc == Activity.RESULT_OK ? "sent" : "failed");
                    o.put("code", rc);
                } else {
                    o.put("status", "delivered");
                }
                emit("sms", o);
            } catch (Exception ignored) {}
        }
    };

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        web = new WebView(this);
        web.setBackgroundColor(0xFF111215);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setGeolocationEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setSaveFormData(false);
        if (Build.VERSION.SDK_INT >= 26) s.setSafeBrowsingEnabled(true);
        WebView.setWebContentsDebuggingEnabled(false);
        web.addJavascriptInterface(new Bridge(), "ArtemisNative");

        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (!HOST.equals(u.getHost())) return null;
                String p = u.getPath() == null ? "/" : u.getPath();
                if (p.equals("/") || p.isEmpty()) p = "/index.html";
                if (p.equals("/track")) p = "/track.html";
                try {
                    InputStream in = getAssets().open(p.substring(1));
                    WebResourceResponse r = new WebResourceResponse(mime(p), "utf-8", in);
                    Map<String, String> h = new HashMap<>();
                    h.put("Cache-Control", "no-cache");
                    r.setResponseHeaders(h);
                    return r;
                } catch (Exception e) {
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", new HashMap<String, String>(), null);
                }
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (HOST.equals(u.getHost())) return false;
                openExternal(u);
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(final PermissionRequest r) {
                ui.post(() -> {
                    List<String> need = new ArrayList<>();
                    for (String res : r.getResources()) {
                        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) need.add(Manifest.permission.RECORD_AUDIO);
                        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)) need.add(Manifest.permission.CAMERA);
                    }
                    if (allGranted(need)) { r.grant(r.getResources()); return; }
                    pendingWebPerm = r;
                    requestPermissions(need.toArray(new String[0]), REQ_WEB);
                });
            }
            @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
                if (has(Manifest.permission.ACCESS_FINE_LOCATION) || has(Manifest.permission.ACCESS_COARSE_LOCATION)) { cb.invoke(origin, true, false); return; }
                geoCb = cb; geoOrigin = origin;
                requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_GEO);
            }
        });

        IntentFilter f = new IntentFilter();
        f.addAction(ACTION_SENT);
        f.addAction(ACTION_DELIVERED);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(smsReceiver, f, Context.RECEIVER_NOT_EXPORTED);
        else registerReceiver(smsReceiver, f);

        if (b != null) web.restoreState(b);
        else web.loadUrl("https://" + HOST + "/index.html");
    }

    @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }

    @Override public void onBackPressed() {
        if (web.canGoBack()) web.goBack(); else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        stopSpeech();
        try { unregisterReceiver(smsReceiver); } catch (Exception ignored) {}
        super.onDestroy();
    }

    static String mime(String p) {
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js")) return "text/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".wasm")) return "application/wasm";
        if (p.endsWith(".gz")) return "application/gzip";
        if (p.endsWith(".json") || p.endsWith(".webmanifest")) return "application/json";
        return "application/octet-stream";
    }

    void openExternal(Uri u) {
        try {
            String sc = u.getScheme() == null ? "" : u.getScheme();
            Intent i;
            if (sc.equals("sms") || sc.equals("smsto")) i = new Intent(Intent.ACTION_SENDTO, u);
            else if (sc.equals("tel")) i = new Intent(Intent.ACTION_DIAL, u);
            else i = new Intent(Intent.ACTION_VIEW, u);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
        } catch (Exception e) {
            try { Intent i = new Intent(Intent.ACTION_VIEW, u); i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); startActivity(i); } catch (Exception ignored) {}
        }
    }

    boolean has(String p) { return checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED; }
    boolean allGranted(List<String> ps) { for (String p : ps) if (!has(p)) return false; return true; }
    static String[] permsFor(String name) {
        switch (name) {
            case "mic": return new String[]{Manifest.permission.RECORD_AUDIO};
            case "location": return new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION};
            case "sms": return new String[]{Manifest.permission.SEND_SMS};
            case "camera": return new String[]{Manifest.permission.CAMERA};
            default: return new String[0];
        }
    }

    void emit(String type, JSONObject o) {
        final String js = "window.__artemisNative&&window.__artemisNative('" + type + "'," + JSONObject.quote(o.toString()) + ")";
        ui.post(() -> { if (web != null) web.evaluateJavascript(js, null); });
    }
    void emitPerm(String name, boolean granted) {
        try { JSONObject o = new JSONObject(); o.put("name", name); o.put("granted", granted); emit("perm", o); } catch (Exception ignored) {}
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        boolean ok = res.length > 0;
        boolean any = false;
        for (int r : res) { if (r != PackageManager.PERMISSION_GRANTED) ok = false; else any = true; }
        if (code == REQ_WEB && pendingWebPerm != null) {
            if (ok) pendingWebPerm.grant(pendingWebPerm.getResources()); else pendingWebPerm.deny();
            pendingWebPerm = null;
        } else if (code == REQ_GEO && geoCb != null) {
            geoCb.invoke(geoOrigin, any, false); geoCb = null;
        } else if (code == REQ_SPEECH) {
            Object[] p = pendingSpeech; pendingSpeech = null;
            if (ok && p != null) startSpeech((String) p[0], (Boolean) p[1], (Boolean) p[2], (Integer) p[3]);
            else { speechEvent("error", "not-allowed"); speechEvent("end", null); }
        } else if (code == REQ_SMS_SEND) {
            Object[] p = pendingSms; pendingSms = null;
            if (ok && p != null) sendSms((String) p[0], (String) p[1], (String) p[2]);
            else if (p != null) failAllSms((String) p[0], (String) p[1], -1);
        } else if (namedReqs.containsKey(code)) {
            String name = namedReqs.remove(code);
            emitPerm(name, name.equals("location") ? any : ok);
        }
    }

    // ------------------------------------------------------------ speech
    void speechEvent(String event, String error) {
        try { JSONObject o = new JSONObject(); o.put("event", event); if (error != null) o.put("error", error); emit("speech", o); } catch (Exception ignored) {}
    }
    void muteBeep(boolean mute) {
        try {
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (mute && !musicMuted) { am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_MUTE, 0); musicMuted = true; }
            else if (!mute && musicMuted) { am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_UNMUTE, 0); musicMuted = false; }
        } catch (Exception ignored) { musicMuted = false; }
    }
    static String mapError(int e) {
        switch (e) {
            case SpeechRecognizer.ERROR_NO_MATCH:
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT: return "no-speech";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: return "not-allowed";
            case SpeechRecognizer.ERROR_AUDIO: return "audio-capture";
            case SpeechRecognizer.ERROR_CLIENT:
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY: return "aborted";
            case 12: case 13: return "service-not-allowed"; // language not supported / unavailable on device
            default: return "network";
        }
    }
    void stopSpeech() {
        if (sr != null) { try { sr.cancel(); sr.destroy(); } catch (Exception ignored) {} sr = null; }
        muteBeep(false);
    }
    void startSpeech(String lang, boolean local, boolean interim, int maxAlt) {
        if (!has(Manifest.permission.RECORD_AUDIO)) {
            pendingSpeech = new Object[]{lang, local, interim, maxAlt};
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_SPEECH);
            return;
        }
        stopSpeech();
        boolean onDevice = local && Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(this);
        if (!onDevice && !SpeechRecognizer.isRecognitionAvailable(this)) { speechEvent("error", "service-not-allowed"); speechEvent("end", null); return; }
        final SpeechRecognizer me = onDevice ? SpeechRecognizer.createOnDeviceSpeechRecognizer(this) : SpeechRecognizer.createSpeechRecognizer(this);
        sr = me;
        Intent it = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        it.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        it.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
        it.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, interim);
        it.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, Math.max(1, maxAlt));
        it.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
        it.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName());
        it.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 3000L);
        me.setRecognitionListener(new RecognitionListener() {
            boolean done = false;
            void finish() { if (done) return; done = true; muteBeep(false); if (sr == me) { try { me.destroy(); } catch (Exception ignored) {} sr = null; } speechEvent("end", null); }
            void results(Bundle b, boolean fin) {
                if (sr != me) return;
                ArrayList<String> alts = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                float[] conf = b.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES);
                if (alts == null || alts.isEmpty()) return;
                try {
                    JSONObject o = new JSONObject(); o.put("event", "result"); o.put("final", fin);
                    JSONArray a = new JSONArray();
                    for (int i = 0; i < alts.size(); i++) { JSONObject x = new JSONObject(); x.put("t", alts.get(i)); x.put("c", conf != null && i < conf.length ? (double) conf[i] : 0); a.put(x); }
                    o.put("alts", a); emit("speech", o);
                } catch (Exception ignored) {}
            }
            @Override public void onReadyForSpeech(Bundle p) { if (sr != me) return; speechEvent("start", null); ui.postDelayed(() -> muteBeep(false), 600); }
            @Override public void onBeginningOfSpeech() {}
            @Override public void onRmsChanged(float v) {}
            @Override public void onBufferReceived(byte[] b) {}
            @Override public void onEndOfSpeech() {}
            @Override public void onError(int e) { if (sr != me) return; speechEvent("error", mapError(e)); finish(); }
            @Override public void onResults(Bundle b) { results(b, true); finish(); }
            @Override public void onPartialResults(Bundle b) { results(b, false); }
            @Override public void onEvent(int t, Bundle p) {}
        });
        muteBeep(true); // hide the start chime many recognizers play on every restart
        try { me.startListening(it); }
        catch (Exception e) { speechEvent("error", "aborted"); muteBeep(false); sr = null; speechEvent("end", null); }
    }

    // ------------------------------------------------------------ SMS
    void failAllSms(String id, String numbersJson, int code) {
        try {
            JSONArray nums = new JSONArray(numbersJson);
            for (int i = 0; i < nums.length(); i++) {
                JSONObject o = new JSONObject(); o.put("id", id); o.put("number", nums.getString(i)); o.put("status", "failed"); o.put("code", code); emit("sms", o);
            }
        } catch (Exception ignored) {}
    }
    void sendSms(String id, String numbersJson, String body) {
        if (!has(Manifest.permission.SEND_SMS)) {
            pendingSms = new Object[]{id, numbersJson, body};
            requestPermissions(new String[]{Manifest.permission.SEND_SMS}, REQ_SMS_SEND);
            return;
        }
        SmsManager sm;
        try {
            sm = Build.VERSION.SDK_INT >= 31 ? getSystemService(SmsManager.class) : SmsManager.getDefault();
        } catch (Exception e) { failAllSms(id, numbersJson, -2); return; }
        try {
            JSONArray nums = new JSONArray(numbersJson);
            ArrayList<String> parts = sm.divideMessage(body);
            for (int n = 0; n < nums.length(); n++) {
                String num = nums.getString(n);
                JSONObject q = new JSONObject(); q.put("id", id); q.put("number", num); q.put("status", "queued"); q.put("parts", parts.size()); emit("sms", q);
                ArrayList<PendingIntent> sent = new ArrayList<>(), deliv = new ArrayList<>();
                for (int k = 0; k < parts.size(); k++) {
                    Intent si = new Intent(ACTION_SENT).setPackage(getPackageName()).putExtra("id", id).putExtra("number", num);
                    Intent di = new Intent(ACTION_DELIVERED).setPackage(getPackageName()).putExtra("id", id).putExtra("number", num);
                    sent.add(PendingIntent.getBroadcast(this, piCounter++, si, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
                    deliv.add(PendingIntent.getBroadcast(this, piCounter++, di, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
                }
                try { sm.sendMultipartTextMessage(num, null, parts, sent, deliv); }
                catch (Exception e) { JSONObject o = new JSONObject(); o.put("id", id); o.put("number", num); o.put("status", "failed"); o.put("code", -3); emit("sms", o); }
            }
        } catch (Exception e) { failAllSms(id, numbersJson, -4); }
    }

    // ------------------------------------------------------------ encrypted storage (Android Keystore, AES-256-GCM)
    static final String KEY_ALIAS = "artemis-data-v1";
    final Object storeLock = new Object();
    File storeFile() { return new File(getFilesDir(), "artemis.state"); }
    SecretKey dataKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null);
        if (ks.containsAlias(KEY_ALIAS)) return ((KeyStore.SecretKeyEntry) ks.getEntry(KEY_ALIAS, null)).getSecretKey();
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        kg.init(new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
        return kg.generateKey();
    }
    String secureRead() {
        synchronized (storeLock) {
            try {
                File f = storeFile(); if (!f.exists()) return "";
                byte[] all = Files.readAllBytes(f.toPath());
                byte[] iv = java.util.Arrays.copyOfRange(all, 0, 12), ct = java.util.Arrays.copyOfRange(all, 12, all.length);
                Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
                c.init(Cipher.DECRYPT_MODE, dataKey(), new GCMParameterSpec(128, iv));
                return new String(c.doFinal(ct), StandardCharsets.UTF_8);
            } catch (Exception e) { return ""; }
        }
    }
    boolean secureWrite(String data) {
        synchronized (storeLock) {
            try {
                Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
                c.init(Cipher.ENCRYPT_MODE, dataKey());
                byte[] iv = c.getIV(), ct = c.doFinal(data.getBytes(StandardCharsets.UTF_8));
                File tmp = new File(getFilesDir(), "artemis.state.tmp");
                try (FileOutputStream o = new FileOutputStream(tmp)) { o.write(iv); o.write(ct); o.getFD().sync(); }
                return tmp.renameTo(storeFile());
            } catch (Exception e) { return false; }
        }
    }

    // ------------------------------------------------------------ JS bridge
    class Bridge {
        @JavascriptInterface public boolean smsDeclared() {
            try {
                String[] req = getPackageManager().getPackageInfo(getPackageName(), PackageManager.GET_PERMISSIONS).requestedPermissions;
                if (req != null) for (String r : req) if (Manifest.permission.SEND_SMS.equals(r)) return true;
            } catch (Exception ignored) {}
            return false;
        }
        @JavascriptInterface public boolean hasPermission(String name) {
            String[] ps = permsFor(name);
            if (ps.length == 0) return false;
            if (name.equals("location")) { for (String p : ps) if (has(p)) return true; return false; }
            for (String p : ps) if (!has(p)) return false;
            return true;
        }
        @JavascriptInterface public void requestPermission(final String name) {
            ui.post(() -> {
                String[] ps = permsFor(name);
                if (hasPermission(name) || ps.length == 0) { emitPerm(name, ps.length > 0); return; }
                int code = nextReq++;
                namedReqs.put(code, name);
                requestPermissions(ps, code);
            });
        }
        @JavascriptInterface public String secureGet() { return secureRead(); }
        @JavascriptInterface public boolean secureSet(String data) { return data != null && data.length() < 4_000_000 && secureWrite(data); }
        @JavascriptInterface public void secureClear() {
            synchronized (storeLock) { storeFile().delete(); try { KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null); ks.deleteEntry(KEY_ALIAS); } catch (Exception ignored) {} }
            ui.post(() -> { try { web.clearCache(true); web.clearFormData(); web.clearHistory(); android.webkit.WebStorage.getInstance().deleteAllData(); } catch (Exception ignored) {} });
        }
        @JavascriptInterface public void setSecure(final boolean on) {
            ui.post(() -> { if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE); else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE); });
        }
        @JavascriptInterface public boolean speechAvailable() { return SpeechRecognizer.isRecognitionAvailable(MainActivity.this); }
        @JavascriptInterface public boolean onDeviceSpeech() { return Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(MainActivity.this); }
        @JavascriptInterface public boolean canDownloadSpeech() { return Build.VERSION.SDK_INT >= 33 && SpeechRecognizer.isOnDeviceRecognitionAvailable(MainActivity.this); }
        @JavascriptInterface public boolean downloadSpeech(final String lang) {
            if (Build.VERSION.SDK_INT < 33) return false;
            ui.post(() -> {
                try {
                    SpeechRecognizer r = SpeechRecognizer.createOnDeviceSpeechRecognizer(MainActivity.this);
                    Intent it = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                    it.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
                    r.triggerModelDownload(it);
                    ui.postDelayed(r::destroy, 5000);
                } catch (Exception ignored) {}
            });
            return true;
        }
        @JavascriptInterface public void speechStart(final String lang, final boolean local, final boolean interim, final int maxAlt) {
            ui.post(() -> startSpeech(lang, local, interim, maxAlt));
        }
        @JavascriptInterface public void speechStop() { ui.post(MainActivity.this::stopSpeech); }
        @JavascriptInterface public void keepScreenOn(final boolean on) {
            ui.post(() -> { if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); });
        }
        @JavascriptInterface public void share(final String text) {
            ui.post(() -> {
                Intent i = new Intent(Intent.ACTION_SEND); i.setType("text/plain"); i.putExtra(Intent.EXTRA_TEXT, text);
                startActivity(Intent.createChooser(i, "Share alert"));
            });
        }
        @JavascriptInterface public void smsSend(final String id, final String numbersJson, final String body) {
            ui.post(() -> sendSms(id, numbersJson, body));
        }
    }
}
