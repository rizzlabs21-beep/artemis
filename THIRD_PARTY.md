# Third-party components

| Component | Used for | License |
|---|---|---|
| [Vosk](https://alphacephei.com/vosk/) speech models `vosk-model-small-en-in-0.4`, `vosk-model-small-hi-0.22` | Offline SOS-phrase recognition | Apache-2.0 |
| [vosk-browser](https://github.com/ccoreilly/vosk-browser) 0.0.8 (worker patched: model kept in memory, no IndexedDB copy) | Vosk/Kaldi in WebAssembly | Apache-2.0 |
| [YAMNet](https://tfhub.dev/google/yamnet/1) (quantised to uint8 by `tools/quant.js`) | Distress-sound detection | Apache-2.0 |
| [TensorFlow.js](https://github.com/tensorflow/tfjs) + WASM backend 4.x | Running YAMNet | Apache-2.0 |
| [Inter](https://rsms.me/inter/) variable font | UI typeface | OFL-1.1 |
| [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator), [jsQR](https://github.com/cozmo/jsQR) | Cell invite QR codes | MIT / Apache-2.0 |
| [ntfy.sh](https://ntfy.sh) public server | Transport for end-to-end-encrypted relay messages | Service (open-source server, Apache-2.0/GPL-2.0) |
| OpenStreetMap / Google Maps links | Map display & links | ODbL / Google ToS |
