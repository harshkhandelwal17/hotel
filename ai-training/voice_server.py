"""
100% Free & Open-Source Self-Hosted Hindi + English Hinglish Speech-to-Text Server
Powered by Faster-Whisper (zero paid APIs, zero trials).

Install & Run on Server:
  pip install faster-whisper fastapi uvicorn
  uvicorn voice_server:app --host 0.0.0.0 --port 8001

Then set in backend/.env:
  WHISPER_URL=http://127.0.0.1:8001
"""

import base64
import os
import tempfile
from fastapi import FastAPI
from pydantic import BaseModel
from faster_whisper import WhisperModel

MODEL_SIZE = os.getenv("WHISPER_MODEL", "small")
DEVICE = os.getenv("WHISPER_DEVICE", "auto")  # "cuda" on GPU server, "cpu" on CPU server
COMPUTE_TYPE = os.getenv("WHISPER_COMPUTE", "int8")

app = FastAPI(title="NXHotel Self-Hosted Whisper STT")
model = WhisperModel(MODEL_SIZE, device=DEVICE, compute_type=COMPUTE_TYPE)


class SttRequest(BaseModel):
    audioBase64: str
    mimeType: str = "audio/webm"
    language: str = "hi"


@app.get("/health")
def health():
    return {"ok": True, "model": MODEL_SIZE, "device": DEVICE}


@app.post("/stt")
def transcribe(req: SttRequest):
    raw = req.audioBase64
    if "," in raw:
        raw = raw.split(",", 1)[1]
    audio_bytes = base64.b64decode(raw)
    suffix = ".webm" if "webm" in req.mimeType else ".wav"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(audio_bytes)
        tmp_path = tmp.name

    try:
        segments, _ = model.transcribe(
            tmp_path,
            language=req.language or "hi",
            vad_filter=True,
            initial_prompt="Hotel reception Hindi English Hinglish: room number, check in, checkout, guest, Aadhaar, UPI, cash, full paid."
        )
        text = " ".join(seg.text.strip() for seg in segments).strip()
        return {"ok": True, "text": text}
    finally:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)
