# NXHotel Open-Source AI Server Deployment Guide (₹0 API Cost)

Everything runs 100% open-source on your server so client browsers stay fast and light.

## 1. Generate & Train Your Custom Hotel Model (`nx-hotel-agent`)
1. Generate/update the 1,000-sample Hindi + English + Hinglish dataset:
   ```bash
   node ai-training/generate_hotel_dataset.mjs
   ```
2. Fine-tune on your GPU server (or free Google Colab T4 GPU):
   ```bash
   cd ai-training
   pip install unsloth datasets trl transformers accelerate bitsandbytes
   python train_nx_hotel_agent.py
   ```
   This exports `./nx_hotel_gguf/unsloth.Q4_K_M.gguf` (~2 GB).

## 2. Deploy on Ollama Server
1. Install Ollama on your Linux/Mac server:
   ```bash
   curl -fsSL https://ollama.com/install.sh | sh
   ```
2. Register your custom fine-tuned model:
   ```bash
   cd ai-training
   ollama create nx-hotel-agent -f Modelfile
   ```
   *(If you have a GPU server and want an even stronger base model right away without training first, run `ollama pull qwen2.5:7b`.)*

## 3. Connect NXHotel Backend to Your AI Server
In `backend/.env` (or your server environment variables):
```env
OLLAMA_URL=http://127.0.0.1:11434
OLLAMA_MODEL=nx-hotel-agent
```
`backend/src/controllers/voiceAgentController.js` automatically prioritizes `OLLAMA_MODEL` → `nx-hotel-agent` → `qwen2.5:7b` → `qwen2.5:1.5b` → `qwen2.5:3b` and applies strict deterministic validation so malformed values can never corrupt hotel records.

## 4. Recommended Production Server Specs
- **Minimum CPU-only:** 4 vCPU, 8 GB RAM (`nx-hotel-agent` 1.5B GGUF)
- **Recommended GPU (Sub-1s response!):** Any 8 GB+ VRAM GPU (e.g., RTX 3060 / T4 / L4) running `nx-hotel-agent` 3B or `qwen2.5:7b` + optional `faster-whisper` (`small`) for noisy reception environments.
