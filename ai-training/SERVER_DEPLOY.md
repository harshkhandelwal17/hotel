# NXHotel 100% Free & Open-Source Server Deployment Guide (₹0 API Cost Forever)

No paid APIs, no expiring free trials. Everything runs on your own server.

---

## Option A — Fastest Production GPU Server (vLLM + Faster-Whisper)
Best for multi-client production (sub-1 second response, handles concurrent hotels):

1. **Run `vLLM` (OpenAI-Compatible Open-Source Server):**
   ```bash
   pip install vllm
   vllm serve Qwen/Qwen2.5-7B-Instruct --port 8000 --max-model-len 4096
   ```
2. **Connect Backend (`backend/.env`):**
   ```env
   AI_ENGINE_URL=http://127.0.0.1:8000
   AI_MODEL=Qwen/Qwen2.5-7B-Instruct
   ```
3. **Optional — Self-Hosted `Faster-Whisper` for noisy hotel receptions:**
   ```bash
   cd ai-training
   pip install faster-whisper fastapi uvicorn
   uvicorn voice_server:app --host 0.0.0.0 --port 8001
   ```
   And in `backend/.env`:
   ```env
   WHISPER_URL=http://127.0.0.1:8001
   ```

---

## Option B — Zero-Setup Self-Hosted Server (Ollama / llama.cpp)
1. **Install Ollama:**
   ```bash
   curl -fsSL https://ollama.com/install.sh | sh
   ```
2. **Pull base model (if GPU) OR load custom fine-tuned `nx-hotel-agent` (if CPU):**
   - GPU (8 GB+ VRAM): `ollama pull qwen2.5:7b`
   - CPU-only (4–8 GB RAM): train `nx-hotel-agent` using `train_nx_hotel_agent.py` + `nx_hotel_dataset.jsonl` (free on Google Colab T4), then:
     ```bash
     cd ai-training
     ollama create nx-hotel-agent -f Modelfile
     ```
3. **Backend `.env`:**
   ```env
   OLLAMA_URL=http://127.0.0.1:11434
   OLLAMA_MODEL=qwen2.5:7b
   ```
   *(If `AI_ENGINE_URL` is unset, `voiceAgentController.js` automatically uses `OLLAMA_URL` and prioritizes `OLLAMA_MODEL` → `nx-hotel-agent` → `qwen2.5:7b` → `qwen2.5:1.5b` → `qwen2.5:3b`.)*
