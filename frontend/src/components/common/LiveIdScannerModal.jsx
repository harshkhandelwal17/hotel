import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import jsQR from 'jsqr';
import { Camera, QrCode, RefreshCw, ShieldCheck, X, Sparkles } from 'lucide-react';
import { parseAadhaarQrData } from '../../utils/aadhaarQrHelper';

function playScanBeep() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(920, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.14);
  } catch (_) {}
}

/**
 * In-house Live Camera Auto-QR & ID Capture Modal.
 * Continuously scans frames locally for Aadhaar Secure QR (~3.5 fps)
 * and auto-captures on match, or allows 1-tap photo capture for local OCR.
 */
const LiveIdScannerModal = ({ isOpen, side = 'front', onClose, onCaptured }) => {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const timerRef = useRef(null);
  const handledRef = useRef(false);

  const [facingMode, setFacingMode] = useState('environment');
  const [cameraError, setCameraError] = useState('');
  const [qrDetectedHint, setQrDetectedHint] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    handledRef.current = false;
    setCameraError('');
    setQrDetectedHint(false);

    let cancelled = false;
    let detector = null;
    if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
      try {
        detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      } catch (_) {}
    }

    const stopStream = () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };

    const startCamera = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setCameraError('Live camera access requires HTTPS or localhost.');
          return;
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 }
          },
          audio: false
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        // Continuous local QR scanner loop
        timerRef.current = setInterval(async () => {
          if (handledRef.current || !videoRef.current || videoRef.current.readyState < 2) return;
          const video = videoRef.current;
          const vw = video.videoWidth;
          const vh = video.videoHeight;
          if (!vw || !vh) return;

          const canvas = canvasRef.current || document.createElement('canvas');
          canvasRef.current = canvas;
          canvas.width = vw;
          canvas.height = vh;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          ctx.drawImage(video, 0, 0, vw, vh);

          let rawQr = null;
          if (detector) {
            try {
              const codes = await detector.detect(canvas);
              if (codes && codes.length > 0 && codes[0].rawValue) {
                rawQr = { text: codes[0].rawValue, rawBytes: null };
              }
            } catch (_) {}
          }

          if (!rawQr) {
            // Downscale slightly for fast pure-JS jsQR fallback
            const scale = Math.min(1, 720 / Math.max(vw, vh));
            const sw = Math.round(vw * scale);
            const sh = Math.round(vh * scale);
            const scanCanvas = document.createElement('canvas');
            scanCanvas.width = sw;
            scanCanvas.height = sh;
            const sCtx = scanCanvas.getContext('2d', { willReadFrequently: true });
            sCtx.drawImage(canvas, 0, 0, sw, sh);
            const imgData = sCtx.getImageData(0, 0, sw, sh);
            const hit = jsQR(imgData.data, sw, sh, { inversionAttempts: 'dontInvert' });
            if (hit && hit.data) {
              rawQr = {
                text: hit.data,
                rawBytes: hit.binaryData ? new Uint8Array(hit.binaryData) : null
              };
            }
          }

          if (rawQr && !handledRef.current) {
            const parsed = parseAadhaarQrData(rawQr.text, rawQr.rawBytes);
            if (parsed && parsed.fullName) {
              handledRef.current = true;
              setQrDetectedHint(true);
              playScanBeep();

              canvas.toBlob(
                (blob) => {
                  stopStream();
                  if (blob) {
                    const file = new File([blob], `aadhaar_qr_${Date.now()}.jpg`, { type: 'image/jpeg' });
                    onCaptured(file, { qrData: parsed });
                  }
                },
                'image/jpeg',
                0.92
              );
            }
          }
        }, 280);
      } catch (err) {
        setCameraError(err?.message || 'Could not access camera. Please grant camera permission.');
      }
    };

    startCamera();
    return () => {
      cancelled = true;
      stopStream();
    };
  }, [isOpen, facingMode, onCaptured]);

  const handleManualCapture = () => {
    if (handledRef.current || !videoRef.current || videoRef.current.readyState < 2) return;
    handledRef.current = true;
    playScanBeep();
    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
        }
        if (blob) {
          const file = new File([blob], `id_cam_${side}_${Date.now()}.jpg`, { type: 'image/jpeg' });
          onCaptured(file, null);
        }
      },
      'image/jpeg',
      0.92
    );
  };

  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-[9999] bg-black/85 backdrop-blur-sm flex items-center justify-center p-3">
      <div className="bg-gray-950 border border-gray-800 rounded-3xl max-w-lg w-full overflow-hidden shadow-2xl text-white">
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-gray-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
              <QrCode size={17} />
            </div>
            <div>
              <h3 className="text-sm font-black tracking-tight">
                Live Smart ID Scanner ({side === 'back' ? 'Back / QR' : 'Front ID'})
              </h3>
              <p className="text-[10px] text-gray-400 font-semibold">
                Auto-scans Aadhaar QR instantly or click Capture for local text OCR
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
              className="p-2 rounded-xl bg-gray-900 hover:bg-gray-800 text-gray-300 cursor-pointer"
              title="Switch Camera"
            >
              <RefreshCw size={15} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-gray-900 hover:bg-gray-800 text-gray-300 cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Camera Viewport */}
        <div className="relative bg-black aspect-[4/3] w-full flex items-center justify-center overflow-hidden">
          {cameraError ? (
            <div className="p-6 text-center space-y-2">
              <p className="text-xs font-bold text-rose-400">{cameraError}</p>
              <p className="text-[11px] text-gray-400">
                Use Camera or Upload buttons instead.
              </p>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                playsInline
                muted
                className="w-full h-full object-cover"
              />
              {/* Scanning Alignment Guide */}
              <div className="pointer-events-none absolute inset-6 sm:inset-8 border-2 border-dashed border-emerald-400/70 rounded-2xl flex items-end justify-center pb-2.5">
                <span className="px-2.5 py-1 rounded-full bg-black/70 text-[10px] font-black text-emerald-300 flex items-center gap-1.5">
                  {qrDetectedHint ? (
                    <>
                      <ShieldCheck size={12} /> Aadhaar QR Captured!
                    </>
                  ) : (
                    <>
                      <Sparkles size={11} className="animate-pulse" />
                      {side === 'back'
                        ? 'Hold Aadhaar QR inside frame for auto-capture...'
                        : 'Align ID Card cleanly & click Capture'}
                    </>
                  )}
                </span>
              </div>
            </>
          )}
        </div>

        {/* Actions */}
        <div className="p-4 bg-gray-950 border-t border-gray-800 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl bg-gray-900 hover:bg-gray-800 text-gray-300 text-xs font-bold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={Boolean(cameraError)}
            onClick={handleManualCapture}
            className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-gray-950 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
          >
            <Camera size={15} />
            <span>Capture ID Photo</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default LiveIdScannerModal;
