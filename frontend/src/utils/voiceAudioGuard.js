/**
 * NX AI Voice Audio Guard
 * -----------------------
 * Uses Web Audio API (hardware echoCancellation + noiseSuppression + autoGainControl:false
 * + 280Hz–3400Hz human vocal bandpass filter + adaptive ambient noise floor) to:
 *
 * 1. Focus on the dominant / closest speaker (highest vocal-band energy above room noise),
 *    filtering out faint distant hotel lobby chatter, TV, and AC/fan hum.
 * 2. Track live vocal activity (`isUserCurrentlySpeaking()`) so the silence auto-submit
 *    timer NEVER cuts the user off while they are still talking!
 *
 * Note: Raw-volume auto-barge-in during OS speechSynthesis is intentionally NOT triggered
 * on laptop speakers because OS TTS bypasses browser WebRTC AEC and would cut off AI speech.
 */

export function createVoiceAudioGuard({
  onMeter,
  isAiSpeaking
} = {}) {
  let stream = null;
  let audioCtx = null;
  let source = null;
  let highpass = null;
  let lowpass = null;
  let analyser = null;
  let timer = null;
  let active = false;
  let starting = false;

  // Adaptive acoustic state
  let ambientFloor = 0.02;
  let utterancePeakScore = 0;
  let dominantFrames = 0;
  let lastDominantAt = 0;
  let lastVocalActivityAt = 0;
  let lastMeterAt = 0;
  let timeBuf = null;
  let freqBuf = null;

  const SAMPLE_INTERVAL_MS = 60;
  let lastReportedPct = -1;
  let lastReportedDominant = null;

  function computeVocalScore() {
    if (!analyser || !timeBuf || !freqBuf) return 0;
    analyser.getFloatTimeDomainData(timeBuf);
    let sumSq = 0;
    for (let i = 0; i < timeBuf.length; i++) {
      const v = timeBuf[i];
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / timeBuf.length);

    analyser.getByteFrequencyData(freqBuf);
    const sampleRate = audioCtx?.sampleRate || 48000;
    const binHz = sampleRate / analyser.fftSize;
    const startBin = Math.max(1, Math.floor(300 / binHz));
    const endBin = Math.min(freqBuf.length - 1, Math.ceil(2800 / binHz));
    let bandSum = 0;
    let peakBin = 0;
    const count = Math.max(1, endBin - startBin + 1);
    for (let b = startBin; b <= endBin; b++) {
      const val = freqBuf[b];
      bandSum += val;
      if (val > peakBin) peakBin = val;
    }
    const avgBand = bandSum / count / 255;
    const peakNorm = peakBin / 255;

    return Math.min(1, rms * 3.6 + avgBand * 0.35 + peakNorm * 0.2);
  }

  function tick() {
    if (!active || !analyser) return;
    const now = Date.now();
    const aiSpeaking = Boolean(isAiSpeaking?.());

    const score = computeVocalScore();
    const dominantThreshold = Math.max(0.042, ambientFloor * 1.75);
    const isDominant = !aiSpeaking && score >= dominantThreshold;

    // Update rolling ambient noise floor ONLY when quiet and AI is not speaking
    if (!aiSpeaking && score < ambientFloor * 1.6) {
      ambientFloor = Math.min(0.16, Math.max(0.012, ambientFloor * 0.95 + score * 0.05));
    }

    if (!aiSpeaking) {
      if (score > utterancePeakScore) utterancePeakScore = score;
      if (score >= Math.max(0.032, ambientFloor * 1.4)) {
        lastVocalActivityAt = now;
      }
      if (isDominant) {
        dominantFrames += 1;
        lastDominantAt = now;
      }
    }

    if (onMeter && now - lastMeterAt >= 150) {
      lastMeterAt = now;
      const pct = aiSpeaking ? 0 : Math.min(100, Math.round((score / Math.max(0.2, dominantThreshold * 2.4)) * 100));
      if (Math.abs(pct - lastReportedPct) >= 5 || isDominant !== lastReportedDominant) {
        lastReportedPct = pct;
        lastReportedDominant = isDominant;
        onMeter({
          level: pct,
          isDominant,
          ambientFloor: Number(ambientFloor.toFixed(3))
        });
      }
    }
  }

  async function start() {
    if (active || starting) return true;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return false;
    }
    starting = true;
    try {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: false, // Keep AGC OFF so distant/background voices are NOT amplified
            channelCount: 1
          }
        });
      } catch (_) {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true
          }
        });
      }

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) {
        stop();
        return false;
      }
      audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume().catch(() => {});
      }

      source = audioCtx.createMediaStreamSource(stream);

      // Human vocal bandpass filter (280 Hz – 3400 Hz) strips AC/fan hum & high-freq clatter
      highpass = audioCtx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = 280;
      highpass.Q.value = 0.7;

      lowpass = audioCtx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 3400;
      lowpass.Q.value = 0.7;

      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.35;

      source.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(analyser);

      timeBuf = new Float32Array(analyser.fftSize);
      freqBuf = new Uint8Array(analyser.frequencyBinCount);

      active = true;
      resetUtterance();
      timer = setInterval(tick, SAMPLE_INTERVAL_MS);
      return true;
    } catch (_) {
      stop();
      return false;
    } finally {
      starting = false;
    }
  }

  function stop() {
    active = false;
    starting = false;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    try { source?.disconnect(); } catch (_) {}
    try { highpass?.disconnect(); } catch (_) {}
    try { lowpass?.disconnect(); } catch (_) {}
    try { analyser?.disconnect(); } catch (_) {}
    try { audioCtx?.close?.(); } catch (_) {}
    try {
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    } catch (_) {}
    stream = null;
    audioCtx = null;
    source = null;
    highpass = null;
    lowpass = null;
    analyser = null;
    timeBuf = null;
    freqBuf = null;
  }

  function resetUtterance() {
    utterancePeakScore = 0;
    dominantFrames = 0;
  }

  /**
   * True if the user is actively making vocal sound within the last 900ms
   * (prevents silence timer from cutting them off mid-sentence!).
   */
  function isUserCurrentlySpeaking() {
    if (!active) return false;
    return Date.now() - lastVocalActivityAt < 900;
  }

  /**
   * Returns true if the speech segment had clear close-mic dominant vocal energy
   * (filters out faint distant background chatter while never dropping real close speech).
   */
  function isDominantVoiceVerified(sttConfidence = 1, transcriptLength = 0) {
    if (!active) return true;
    const dominantThreshold = Math.max(0.042, ambientFloor * 1.75);
    const recentDominant = Date.now() - lastDominantAt < 6000;
    if (dominantFrames >= 1 || (recentDominant && utterancePeakScore >= dominantThreshold)) {
      return true;
    }
    // Clear multi-word sentence with good STT confidence & audible vocal energy passes
    if (transcriptLength >= 8 && sttConfidence >= 0.7 && utterancePeakScore >= Math.max(0.025, ambientFloor * 1.25)) {
      return true;
    }
    return false;
  }

  return {
    start,
    stop,
    resetUtterance,
    isUserCurrentlySpeaking,
    isDominantVoiceVerified,
    isActive: () => active
  };
}
