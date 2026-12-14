<div align="center">

# Artemis

### A women's safety app that keeps listening when you can't reach your phone

**Built by team BROS4HER for the iQOO Builders Cup 2026 · Open Innovation track**

[Download the APK](https://artemis-site-orcin.vercel.app) · [Project brief](https://artemis-site-orcin.vercel.app/brief) · Android 8.0+ · v1.4 · No account, no API keys, no paid services

</div>

---

## The problem

In a dangerous moment, unlocking a phone, opening an app and finding the SOS button is often impossible. Many safety apps also send help requests to the cloud, which raises privacy problems, or they only work with a good internet connection.

## What Artemis does

Artemis has two connected sides.

### 1. Women's Safety Mode
- **Safe Mode.** Turn it on before you travel. While Artemis is on screen, it listens for help without you touching the phone. Pocket mode keeps the screen dark while listening continues.
- **Secret SOS phrase.** Pick a phrase from **21 tested phrases** (16 English, 5 Hindi), such as *"the yellow kite is flying"*. You can say it naturally, even during a phone call. Speech recognition runs **on the phone** with Vosk, so it works offline and no audio ever leaves the device.
- **Distress-sound AI.** A YAMNet model on the phone listens for screams and shouting.
- **Fall and struggle detection.** The motion sensors spot a hard fall followed by stillness, or violent shaking.
- **10-second cancel countdown.** Every automatic trigger can be cancelled with your PIN. A **duress PIN** looks like it cancels the alert but secretly keeps it going.
- **Manual SOS** always works, with one long press.
- **SMS to trusted contacts.** The text includes your name, the time, your GPS location, a Google Maps link and an alert ID. AI-triggered alerts add a "Why:" line, for example *"Why: SOS phrase heard (95% match)"*. In the full APK the SMS is sent automatically and shows sent and delivered reports.
- **Incident summary.** A short on-device log of what was heard and sensed is attached to the alert as evidence.

### 2. Safety Cell Mode (responder dashboard)
- A campus, workplace or community "safety cell" receives alerts in real time.
- Responders acknowledge alerts, see live location updates and resolve incidents.
- The woman sees **"Seen by responder"** and **"Help is coming"** on her own screen.
- To try it, choose Safety Cell on the start screen and use the demo code `ARTEMIS-DEMO-2026`.

> Artemis responders are people a cell owner invites. They are **not** verified police or emergency services. Always call **112** in an emergency.

## Screenshots

| Start | Home (Safe Mode) | SOS sent | Responder dashboard |
|---|---|---|---|
| ![](docs/screenshots/01-entry.png) | ![](docs/screenshots/09-home.png) | ![](docs/screenshots/11-alert.png) | ![](docs/screenshots/03-cell-dash.png) |

![Tested phrase picker](docs/screenshots/phrase-picker.png)

## What works today, what is simulated, what comes next

| ✅ Works today | 🧪 Simulated / limited | 🔭 Future |
|---|---|---|
| Offline voice phrase (Vosk en-IN + hi) | Listening only while the app is in the foreground (pocket mode helps) | Background listening through an Android foreground service |
| Scream detection (YAMNet, on-device) | The responder cell is a demo group, not real emergency services | Partnerships with campus security and police (112 ERSS) |
| Fall and struggle detection | Live tracking page needs a public host | Wear OS / smartwatch trigger, power-button trigger |
| Auto-SMS with sent and delivered reports (full APK) | | Integration with telecom location services |
| End-to-end encrypted relay to the safety cell | | More Indian languages (Tamil, Bengali, Marathi…) |
| PBKDF2 PINs, duress PIN, Keystore-encrypted storage | | |

## How it works

```
 ┌──────────────────────── Phone (WebView app) ────────────────────────┐
 │  One shared mic ──► AGC (volume boost) ──► Vosk listener A (phrase + │
 │                 │                          everyday words)           │
 │                 │                     └──► Vosk listener B (phrase   │
 │                 │                          only)  ──► phrase match   │
 │                 └──► YAMNet (uint8) ──► scream / shout score         │
 │  Accelerometer ──► fall & struggle detector                          │
 │            ▼ any trigger                                             │
 │  10 s PIN countdown ──► GPS fix ──► SMS (native) + encrypted relay    │
 └───────────────────────────────────────────────────────────┬─────────┘
                       AES-GCM / ECDH P-256, ciphertext only   │
                                                    ntfy.sh topics
                                                               ▼
                                     Safety Cell dashboard (responders)
```

- **Voice.** Vosk runs in a grammar-restricted keyword-spotting mode. Two recognisers share the same audio: listener A uses the phrase plus everyday filler words with lenient matching, so ordinary talk is not mistaken for the phrase; listener B uses the phrase alone with strict matching. Either one can trigger. Phrase words are checked against the model's vocabulary, so a word the model can't hear is flagged when you set it up.
- **Phrase benchmark.** `tools/voice-bench` synthesises every candidate phrase with 6 voices × 2 speeds × 5 conditions (clean, 15 dB and 8 dB noise, very quiet, quiet plus noisy) and tests 40 negative sentences. Only phrases with **≥ 95% detection and 0 false alarms** (English), or the best Hindi ones, were added to the app. Full results: [`tools/voice-bench/bench2.txt`](tools/voice-bench/bench2.txt).
- **Relay.** No server of our own is needed. Cell records, alerts and acknowledgements are encrypted on the device and passed through public [ntfy.sh](https://ntfy.sh) topics. Cell IDs are derived from the cell's public keys, alerts are sealed to the cell with ECDH, and owner updates are signed with ECDSA. ntfy only ever sees ciphertext. `web/server.js` is an optional self-hosted relay with the same API.
- **Privacy.** No accounts and no analytics. Audio is never recorded or uploaded. PINs are hashed with PBKDF2, app state is encrypted with an Android Keystore key, and the WebView is hardened (no file access, no mixed content, no remote debugging).

## Tech stack

- **App:** vanilla JavaScript, HTML and CSS (no framework), Inter font.
- **Android shell:** Java WebView with `WebViewAssetLoader`, a JS bridge for SMS, permissions, vibration and Keystore, and a Gradle-free build (`aapt2` → `javac` → `d8` → `apksigner`).
- **On-device AI:** Vosk / Kaldi (WebAssembly), YAMNet in TensorFlow.js WASM, DeviceMotion.
- **Crypto:** WebCrypto (AES-GCM, ECDH and ECDSA P-256, PBKDF2, SHA-256).
- **Relay:** ntfy.sh, plus an optional Node.js server with zero runtime dependencies.

## Repository layout

```
web/public/        the app (index.html, app.js, ai.js, relay-cloud.js, native.js, styles.css, track.html)
web/public/ai/     Vosk models + vocabularies, YAMNet uint8 model, TF.js
web/server.js      optional self-hosted relay + static server
android/           AndroidManifest, MainActivity (Java), resources, build.sh
tools/voice-bench/ phrase benchmark (espeak-ng + Vosk + the app's own matcher)
tools/tests/       Playwright end-to-end tests
docs/screenshots/
```

## Run it

**In a browser:**
```bash
cd web && node server.js        # http://localhost:3000
```
Chrome or Edge on Android give the best results. Mic and location need `localhost` or HTTPS.

**Build the APK:**
```bash
export ANDROID_BT=$ANDROID_HOME/build-tools/34.0.0
export ANDROID_JAR=$ANDROID_HOME/platforms/android-34/android.jar
export KEYSTORE=~/artemis.jks KS_PASS=yourpassword
VC=7 VN=1.4 android/build.sh              # full build (auto-SMS)
LITE=1 VC=7 VN=1.4-lite android/build.sh  # without the SMS permission
```

**Install note:** Google Play Protect may warn about an unknown app. Tap **More details → Install anyway**. The Lite APK has no SMS permission and is less likely to be blocked; it opens your messaging app with the SOS text filled in instead.

## Team BROS4HER

Built for the **iQOO Builders Cup 2026**, Open Innovation track.

## License

MIT. See [LICENSE](LICENSE). Third-party models and libraries keep their own licences; see [THIRD_PARTY.md](THIRD_PARTY.md).
