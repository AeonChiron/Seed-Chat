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

## Done in 1.1.0

- Short model names: the message box says "Message Qwen4", the pill says "Qwen4-abliterated".
- Update button, top right. Checks github.com/AeonChiron/Seed-Chat/version.txt once at start (one small
  request) and lights up when there's a newer version. One click downloads the repo zip, backs up the
  current files to `backup\<version>\`, copies the new ones in (never data\, models\, backup\), and
  restarts server.ps1 by itself if it changed.
- Voice typing: mic button (Ctrl+M). Whisper base q8 runs in the page with transformers.js 4.3.2 and
  onnxruntime-web asyncify wasm, served from `vendor/`. Pressing "Download speech model" in Models and setup
  downloads the three library files from jsDelivr (checked against SHA-256 in server.ps1) and the model
  into `models\whisper-base\` from Hugging Face. `vendor/` is NOT in git: GitHub push protection flags a
  false-positive "Mistral AI API Key" inside transformers.min.js, so don't commit it.
- Read aloud on replies, using only Windows voices that run on the PC (`voice.localService`).
- Retry (Alt+R), Esc stops a reply, Ctrl+K model menu, Ctrl+N new chat, / focuses the message box.
- server.ps1 sends COOP/COEP headers so the page is cross-origin isolated (multi-threaded wasm).

## Not yet checked on Seed's PC

- Real Whisper inference (tested in Chrome only up to the model lookup; the model was a mock 404).
- The update and restart flow in Windows PowerShell 5.1 (server.ps1 was reviewed but not run).
- Read aloud voices in Edge.

## Next ideas

1. Look at the Cloudroom GitHub repo Seed mentioned for architecture ideas. Ask him for the link.
2. OpenCode wired to the local model. Abliterated models follow injected instructions, so only run
   it inside one throwaway project folder with approval prompts on.

## Testing

`tests/` has a mock app server + mock Ollama and a Playwright script used to test the UI in headless Chrome.
Run `python tests/mock.py SeedChat.html` then `python tests/run.py` or `python tests/run2.py`.
