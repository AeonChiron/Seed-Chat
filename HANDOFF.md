# Seed Chat handoff

Seed Chat is Seed's private local chat app for abliterated models running in Ollama on his Windows PC.
This file covers where the app stands, what was checked on his real PC, and what to build next.

## Owner preferences (read first)

- As local and private as possible. Chats never leave the PC. No accounts, no hosting, no CDNs at runtime.
- Plain, short copy in the app (no AI-sounding filler). Sentence case.
- When you need his folders, ask for one dedicated folder, not a broad one like Documents.
- Don't say something works unless you saw it work. Say what you tested and what you didn't.

## How it runs

```
Start Seed Chat.bat  ->  powershell -ExecutionPolicy Bypass -File server.ps1
server.ps1           ->  HttpListener on http://localhost:8765 (this PC only), opens Edge --app window
SeedChat.html        ->  the whole UI; fonts, marked and DOMPurify inlined (built by build.py)
data\chats.json      ->  saved chats (git-ignored)
```

- The page talks to Ollama directly at `http://127.0.0.1:11434`. Ollama's default allowed origins include
  `http://localhost:*`, so no `OLLAMA_ORIGINS` change is needed.
- server.ps1 only answers requests whose Host is localhost:8765, whose Origin (if any) is that same address,
  and, for /api/*, that carry `X-Seed: 1`. That keeps other websites in the browser out.
- Endpoints: `GET /`, `GET /api/ping`, `GET|PUT /api/chats`, `GET /api/hw` (RAM, GPU, VRAM, disk,
  Ollama path, OLLAMA_HOST), `POST /api/start-ollama`, `POST /api/quit`.
- The page's CSP allows connections only to itself and 127.0.0.1:11434.
- Edit `src/page.html` and `src/app.js`, then run `python build.py`. Don't hand-edit SeedChat.html.

## Checked on Seed's real PC (Dec 19 2026)

- Windows, RTX 5070 (12 GB), 31.6 GB RAM (only 9.4 GB free at the time), 873 GB free on C:.
- Ollama 0.40.25 at `%LOCALAPPDATA%\Programs\Ollama\ollama.exe`, OLLAMA_HOST not set.
- server.ps1 `/api/hw` worked.
- Model downloaded and working: `huihui_ai/Qwen4-abliterated:35b-a3b-UD-Q3_K_XL` (31.8 GB).
  At num_ctx 32768: 26.3 tokens/s, 8.9 GB on the GPU, the rest in RAM.
- First load crashed with `CUDA error: shared object initialization failed` (exit 0xc0000409).
  Known Ollama bug on RTX 50-series under Windows, worse when free memory is low
  (ollama/ollama#17380, #18232, #20241; proposed fix PR #18978 is still open).
  Second try worked. The app now retries once by itself. A permanent fix is `setx CUDA_MODULE_LOADING EAGER`
  then restarting Ollama. Seed hasn't done that yet.
- Not yet seen on his PC: the chat UI itself in Edge with the real model, the setup sheet, the Close button.
  Those were only tested in headless Chrome against a mock Ollama.

## Things learned the hard way

- Every GGUF in `huihui-ai/Huihui-Qwen4-35B-A3B-abliterated-GGUF` on Hugging Face is split in parts, and
  Ollama refuses to pull split GGUFs from hf.co. Use huihui's own Ollama builds:
  `huihui_ai/Qwen4-abliterated:35b-a3b-<quant>` (sizes on ollama.com/huihui_ai/Qwen4-abliterated/tags).
- Ollama model pulls before 0.35.0 have a path traversal flaw (CVE-2026-103663). The app blocks
  downloads on older versions.
- Claude's built-in browser pane can't fetch 127.0.0.1:11434 from the localhost:8765 page. Edge can.
  For testing from the built-in browser, open a tab on 127.0.0.1:11434 and call the API same-origin.

## Next tasks (Seed asked for these)

1. **Shorter model name.** The message box says "Message Huihui Qwen4-abliterated ..." - make it short,
   e.g. "Message Qwen4". The model pill can show "Qwen4-abliterated"; the full name stays in the menu.
2. **Voice typing that stays local.** Mic button in the composer. Plan:
   - Whisper in the page with transformers.js 4.3.2 (`@huggingface/transformers`) on the wasm backend.
     Serve `vendor/transformers.min.js`, `vendor/ort-wasm-simd-threaded.jsep.mjs` and the matching
     `.wasm` from onnxruntime-web `1.31.0-dev.20260914-8d85527a0` (the version transformers 4.3.2 depends on).
     Set `env.backends.onnx.wasm.wasmPaths = "/vendor/"`, `env.allowRemoteModels = false`,
     `env.localModelPath = "/models/"`.
   - Model `onnx-community/whisper-base` (multilingual: Seed writes English and French), dtype q8:
     config.json, generation_config.json, preprocessor_config.json, tokenizer.json, tokenizer_config.json,
     onnx/encoder_model_quantized.onnx (23 MB), onnx/decoder_model_merged_quantized.onnx (54 MB).
     server.ps1 downloads these once into `models\whisper-base\` when Seed presses a button, then
     serves `/models/` and `/vendor/` as static files (guard against path traversal; .wasm must be
     served as application/wasm).
   - CSP needs `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'` and `worker-src 'self' blob:`.
   - Record with MediaRecorder, decode with `new AudioContext({ sampleRate: 16000 })`, transcribe,
     append to the input. Don't use the Web Speech recognition API: in Edge it sends audio to Microsoft.
   - Seed's wording was "mic myself up so I can hear my audio" - confirm whether he also wants replies
     read aloud. If so, use speechSynthesis with `voice.localService === true` only (Edge's
     "Online (Natural)" voices are cloud).
3. **Update button, no manual restart.** Repo is public at github.com/AeonChiron/seed-chat.
   - `version.txt` holds the version. "Check for updates" reads
     `https://raw.githubusercontent.com/AeonChiron/seed-chat/main/version.txt`.
   - "Update" downloads `https://codeload.github.com/AeonChiron/seed-chat/zip/refs/heads/main`,
     backs up the current files to `backup\<version>\`, copies the new ones over, never touches
     `data\`, `models\` or `backup\`. If server.ps1 changed, stop the listener, start a fresh
     server.ps1 with a -NoOpen switch, and have the page poll /api/ping then reload.
   - PowerShell 5.1: set `[Net.ServicePointManager]::SecurityProtocol = 'Tls12'` and
     `$ProgressPreference = 'SilentlyContinue'` before downloads.
4. **Look at the Cloudroom GitHub repo** Seed mentioned for architecture ideas. Ask him for the link.
   (Cloudroom made `davidondrej/Qwen4-35B-A3B-Cloudroom-GGUF`; Seed has `.cloudroom` folders in his home.)
5. Later: OpenCode wired to the local model. Abliterated models follow injected instructions, so only run
   it inside one throwaway project folder with approval prompts on.

## Testing

`tests/` has a mock app server + mock Ollama and a Playwright script used to test the UI in headless Chrome.
Run `python tests/mock.py SeedChat.html` then `python tests/run.py`.
