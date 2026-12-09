/**
 * NX AI Voice Audio Guard
 * -----------------------
 * Uses Web Audio API (hardware echoCancellation + noiseSuppression + autoGainControl:false
 * + 280Hz–3400Hz human vocal bandpass filter + adaptive ambient noise floor) to:
 *
 * 1. Focus ONLY on the dominant / closest speaker (highest vocal-band energy above room noise),
 *    filtering out distant hotel lobby chatter, TV, AC/fan hum, and background murmur.
 * 2. Detect real-time hands-free BARGE-IN when the user speaks while NX AI is speaking,
 *    immediately pausing TTS so the agent stops, listens, and executes the new instruction.
 */

export function createVoiceAudioGuard({
  onBargeIn,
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
  let ambientFloor = 0.022;
  let utterancePeakScore = 0;
  let dominantFrames = 0;
  let lastDominantAt = 0;
  let bargeFrames = 0;
  let lastBargeAt = 0;
  let aiSpeakStartedAt = 0;
  let wasAiSpeaking = false;
  let lastMeterAt = 0;
  let timeBuf = null;
  let freqBuf = null;

  const SAMPLE_INTERVAL_MS = 60;
  const BARGE_COOLDOWN_MS = 1400;
  const AI_START_GRACE_MS = 320;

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

    // Emphasize dominant close-mic vocal energy (RMS + peak harmonic formant energy)
    return Math.min(1, rms * 3.6 + avgBand * 0.35 + peakNorm * 0.2);
  }

  function tick() {
    if (!active || !analyser) return;
    const now = Date.now();
    const aiSpeaking = Boolean(isAiSpeaking?.());

    if (aiSpeaking && !wasAiSpeaking) {
      aiSpeakStartedAt = now;
      bargeFrames = 0;
    }
    wasAiSpeaking = aiSpeaking;

    const score = computeVocalScore();
    const dominantThreshold = Math.max(0.058, ambientFloor * 2.05);
    const isDominant = score >= dominantThreshold;

    // Update rolling ambient noise floor ONLY when quiet / non-dominant and AI is not speaking
    if (!aiSpeaking && score < ambientFloor * 1.7) {
      ambientFloor = Math.min(0.18, Math.max(0.012, ambientFloor * 0.95 + score * 0.05));
    }

    if (!aiSpeaking) {
      if (score > utterancePeakScore) utterancePeakScore = score;
      if (isDominant) {
        dominantFrames += 1;
        lastDominantAt = now;
      }
      bargeFrames = 0;
    } else {
      // Hands-free BARGE-IN detection while AI is speaking:
      // Require sustained close-mic vocal energy (> 180ms = 3 frames) above elevated threshold
      // so hardware-cancelled speaker echo or brief claps/clicks NEVER trigger false interrupts.
      const bargeThreshold = Math.max(0.115, ambientFloor * 2.55);
      if (
        now - aiSpeakStartedAt >= AI_START_GRACE_MS &&
        now - lastBargeAt >= BARGE_COOLDOWN_MS &&
        score >= bargeThreshold
      ) {
        bargeFrames += 1;
        if (bargeFrames >= 3) {
          bargeFrames = 0;
          lastBargeAt = now;
          // Mark this utterance as dominant right away since user is actively speaking
          utterancePeakScore = score;
          dominantFrames = 2;
          lastDominantAt = now;
          try {
            onBargeIn?.();
          } catch (_) {}
        }
      } else {
        bargeFrames = Math.max(0, bargeFrames - 1);
      }
    }

    if (onMeter && now - lastMeterAt >= 100) {
      lastMeterAt = now;
      const pct = Math.min(100, Math.round((score / Math.max(0.22, dominantThreshold * 2.4)) * 100));
      onMeter({
        level: pct,
        isDominant,
        ambientFloor: Number(ambientFloor.toFixed(3))
      });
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
        // Fallback for browsers that reject explicit autoGainControl:false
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
    bargeFrames = 0;
  }

  function resetUtterance() {
    utterancePeakScore = 0;
    dominantFrames = 0;
  }

  /**
   * Returns true if the speech segment had strong close-mic dominant vocal energy
   * (or if the Web Audio guard is unavailable, in which case we never block speech).
   */
  function isDominantVoiceVerified(sttConfidence = 1) {
    if (!active) return true;
    const dominantThreshold = Math.max(0.058, ambientFloor * 2.05);
    const recentDominant = Date.now() - lastDominantAt < 4500;
    if (dominantFrames >= 2 || (recentDominant && utterancePeakScore >= dominantThreshold)) {
      return true;
    }
    // High-confidence clear STT with moderate energy (e.g. quiet headset mic) still passes
    if (sttConfidence >= 0.82 && utterancePeakScore >= Math.max(0.036, ambientFloor * 1.45)) {
      return true;
    }
    return false;
  }

  return {
    start,
    stop,
    resetUtterance,
    isDominantVoiceVerified,
    isActive: () => active
  };
}
