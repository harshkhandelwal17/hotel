import React, { useState, useEffect } from 'react';
import {
  Printer, Wifi, Bluetooth, Globe, CheckCircle2, AlertCircle,
  X, Download, RefreshCw, Zap, ChefHat, DollarSign
} from 'lucide-react';
import {
  getPrinterConfig,
  savePrinterConfig,
  getHardwareCapabilities,
  connectBluetoothPrinter,
  pingLocalBridge,
  fetchBridgePrinters,
  downloadLocalPrintBridgeScript,
  downloadBridgeStarterBatch
} from '../../utils/thermalPrinter';
import { printThermalTestSlip } from '../../utils/restaurantReceiptPrint';

export default function PrinterSetupModal({ isOpen, onClose, hostel, onConfigUpdated }) {
  const [cfg, setCfg] = useState(getPrinterConfig);
  const [caps, setCaps] = useState(getHardwareCapabilities);
  const [bridgeOnline, setBridgeOnline] = useState(false);
  const [checkingBridge, setCheckingBridge] = useState(false);
  const [osPrinters, setOsPrinters] = useState([]);
  const [showKitchenSplit, setShowKitchenSplit] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [statusMsg, setStatusMsg] = useState({ type: '', text: '' });

  // Unified UI mode: 'browser' | 'agent' | 'bluetooth'
  const activeUiMode =
    cfg.billTransport === 'bluetooth'
      ? 'bluetooth'
      : (cfg.billTransport === 'os_bridge' || cfg.billTransport === 'wifi_bridge' || cfg.billTransport === 'wifi_server')
        ? 'agent'
        : 'browser';

  const agentSubMode = cfg.billTransport === 'wifi_bridge' || cfg.billTransport === 'wifi_server' ? 'wifi_bridge' : 'os_bridge';

  const checkBridge = async (url) => {
    setCheckingBridge(true);
    const res = await pingLocalBridge(url || cfg.bridgeUrl);
    setBridgeOnline(Boolean(res.online));
    if (res.online) {
      const list = await fetchBridgePrinters(url || cfg.bridgeUrl);
      setOsPrinters(list);
    } else {
      setOsPrinters([]);
    }
    setCheckingBridge(false);
  };

  useEffect(() => {
    if (!isOpen) return;
    const loaded = getPrinterConfig();
    setCfg(loaded);
    setCaps(getHardwareCapabilities());
    setShowKitchenSplit(loaded.kotMode && loaded.kotMode !== 'same');
    setStatusMsg({ type: '', text: '' });
    if (['os_bridge', 'wifi_bridge', 'wifi_server'].includes(loaded.billTransport)) {
      checkBridge(loaded.bridgeUrl);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const updateField = (patch) => {
    const saved = savePrinterConfig(patch);
    setCfg(saved);
    onConfigUpdated?.(saved);
  };

  const selectMainMode = (mode) => {
    setStatusMsg({ type: '', text: '' });
    if (mode === 'browser') {
      updateField({ billTransport: 'browser' });
    } else if (mode === 'agent') {
      const target = agentSubMode;
      updateField({ billTransport: target, skipPreviewOnSettle: true });
      checkBridge(cfg.bridgeUrl);
    } else if (mode === 'bluetooth') {
      updateField({ billTransport: 'bluetooth', skipPreviewOnSettle: true });
    }
  };

  const handlePairBluetooth = async () => {
    setBusyAction('ble');
    setStatusMsg({ type: '', text: '' });
    try {
      const res = await connectBluetoothPrinter();
      updateField({ billTransport: 'bluetooth', skipPreviewOnSettle: true });
      setCaps(getHardwareCapabilities());
      setStatusMsg({ type: 'success', text: `Bluetooth connect ho gaya: ${res.name}` });
    } catch (err) {
      setStatusMsg({ type: 'error', text: err.message });
    } finally {
      setBusyAction('');
    }
  };

  const handleTestPrint = async () => {
    setBusyAction('test');
    setStatusMsg({ type: '', text: '' });
    try {
      const res = await printThermalTestSlip(hostel);
      if (res.printedDirectly) {
        setStatusMsg({ type: 'success', text: 'Test slip turant print ho gayi!' });
      } else {
        setStatusMsg({
          type: 'info',
          text: res.reason === 'browser_dialog_opened'
            ? 'Print window khula hai — apna printer select karke Print dabayein.'
            : `Direct printer connect nahi mila (${res.reason}), isliye normal print window khola hai.`
        });
      }
    } catch (err) {
      setStatusMsg({ type: 'error', text: err.message });
    } finally {
      setBusyAction('');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white w-full max-w-xl rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-orange-500/20 text-orange-300 rounded-xl">
              <Printer size={20} />
            </div>
            <div>
              <h3 className="text-base font-black">Printer Connect Karein</h3>
              <p className="text-[11px] text-slate-300 font-medium">
                Sirf 1 option chunein — baaki software khud sambhal lega
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-white/70 hover:text-white hover:bg-white/10 rounded-full cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {statusMsg.text && (
            <div className={`p-3 rounded-xl border text-xs font-bold flex items-center gap-2 ${
              statusMsg.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : statusMsg.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : 'bg-blue-50 border-blue-200 text-blue-800'
            }`}>
              {statusMsg.type === 'error' ? <AlertCircle size={15} className="shrink-0" /> : <CheckCircle2 size={15} className="shrink-0" />}
              <span>{statusMsg.text}</span>
            </div>
          )}

          {/* 1. Paper Roll Size */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 space-y-2">
            <label className="text-[11px] font-black uppercase tracking-wider text-slate-500">
              1. Aapka Bill Paper Roll Size Kya Hai?
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: '80mm', title: '80mm (Bada Roll)', sub: '3-inch Thermal' },
                { id: '58mm', title: '58mm (Chhota Roll)', sub: '2-inch Mini' },
                { id: 'a4', title: 'A4 Paper', sub: 'Normal Printer' }
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateField({ paperWidth: opt.id })}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    cfg.paperWidth === opt.id
                      ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                      : 'bg-white text-slate-800 border-slate-200 hover:border-slate-400'
                  }`}
                >
                  <div className="text-xs font-black">{opt.title}</div>
                  <div className={`text-[10px] font-semibold ${cfg.paperWidth === opt.id ? 'text-slate-300' : 'text-slate-500'}`}>
                    {opt.sub}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* 2. Simple 3-Option Selector */}
          <div className="space-y-2">
            <label className="text-[11px] font-black uppercase tracking-wider text-slate-500">
              2. Printer Kaise Connect Hai?
            </label>

            <div className="space-y-2">
              {/* OPTION A: Normal System Print */}
              <button
                type="button"
                onClick={() => selectMainMode('browser')}
                className={`w-full p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex items-start gap-3 ${
                  activeUiMode === 'browser'
                    ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                    : 'bg-white text-slate-900 border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className={`p-2 rounded-xl shrink-0 ${activeUiMode === 'browser' ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-700'}`}>
                  <Globe size={18} />
                </div>
                <div className="flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs sm:text-sm font-black">1. Normal Print (Sabse Aasan — Kuch Download Nahi)</span>
                    <span className={`text-[9px] font-black px-2 py-0.5 rounded-full uppercase ${activeUiMode === 'browser' ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-600'}`}>
                      Ready
                    </span>
                  </div>
                  <p className={`text-[11px] mt-0.5 leading-snug ${activeUiMode === 'browser' ? 'text-slate-300' : 'text-slate-500'}`}>
                    Agar PC/Laptop/Mobile mein printer USB ya Wi-Fi se pehle se juda hai, to bas Test Print dabayein aur apna printer chunein.
                  </p>
                </div>
              </button>

              {/* OPTION B: Petpooja-style Instant Agent (USB + Wi-Fi LAN, Zero Popup) */}
              <button
                type="button"
                onClick={() => selectMainMode('agent')}
                className={`w-full p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex items-start gap-3 ${
                  activeUiMode === 'agent'
                    ? 'bg-orange-50 border-orange-500 ring-1 ring-orange-400'
                    : 'bg-white text-slate-900 border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className={`p-2 rounded-xl shrink-0 ${activeUiMode === 'agent' ? 'bg-orange-600 text-white' : 'bg-slate-100 text-slate-700'}`}>
                  <Zap size={18} />
                </div>
                <div className="flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs sm:text-sm font-black text-slate-900">2. Fast Silent Print (Petpooja Jaisa — Bina Popup)</span>
                    <span className="text-[9px] font-black px-2 py-0.5 rounded-full uppercase bg-orange-600 text-white">
                      Counter Best
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                    USB wire printer ya Wi-Fi/LAN (IP) printer par 1 click mein turant slip nikalti hai — koi Chrome print popup nahi khulta.
                  </p>
                </div>
              </button>

              {/* OPTION C: Wireless Bluetooth (Mobile / Tablet) */}
              <button
                type="button"
                onClick={() => selectMainMode('bluetooth')}
                className={`w-full p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex items-start gap-3 ${
                  activeUiMode === 'bluetooth'
                    ? 'bg-blue-50 border-blue-500 ring-1 ring-blue-400'
                    : 'bg-white text-slate-900 border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className={`p-2 rounded-xl shrink-0 ${activeUiMode === 'bluetooth' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700'}`}>
                  <Bluetooth size={18} />
                </div>
                <div className="flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs sm:text-sm font-black text-slate-900">3. Wireless Bluetooth Printer (Mobile / Tablet)</span>
                    <span className="text-[9px] font-black px-2 py-0.5 rounded-full uppercase bg-blue-100 text-blue-800">
                      Portable
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                    Chhote 58mm/80mm bina-wire Bluetooth printer ko Android phone ya tablet se seedha jodne ke liye.
                  </p>
                </div>
              </button>
            </div>
          </div>

          {/* Selected Mode Guide */}
          {activeUiMode === 'browser' && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 text-[11.5px] text-amber-950 space-y-1.5">
              <div className="font-black">Kaise Use Karein:</div>
              <p>1) Printer ka USB/Wi-Fi wire lagayein aur Windows/Mac mein driver install rakhein.</p>
              <p>2) Neeche <strong>Test Print</strong> dabayein — list mein apna printer chunein aur Print karein.</p>
              <p className="pt-1 text-amber-800">
                <strong>Pro Tip:</strong> Agar aap chahte hain ki har bill par Chrome ka print window bhi na aaye, to Chrome shortcut mein <code className="bg-white px-1.5 py-0.5 rounded border border-amber-300 font-mono">--kiosk-printing</code> laga dein.
              </p>
            </div>
          )}

          {activeUiMode === 'agent' && (
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-3.5 space-y-3">
              {/* Sub switch: USB Installed Printer vs Wi-Fi IP */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex bg-white p-1 rounded-xl border border-emerald-200 text-[11px] font-black">
                  <button
                    type="button"
                    onClick={() => updateField({ billTransport: 'os_bridge' })}
                    className={`px-3 py-1 rounded-lg cursor-pointer ${cfg.billTransport === 'os_bridge' ? 'bg-slate-900 text-white' : 'text-slate-600'}`}
                  >
                    USB / Installed Printer
                  </button>
                  <button
                    type="button"
                    onClick={() => updateField({ billTransport: 'wifi_bridge' })}
                    className={`px-3 py-1 rounded-lg cursor-pointer flex items-center gap-1 ${cfg.billTransport === 'wifi_bridge' ? 'bg-slate-900 text-white' : 'text-slate-600'}`}
                  >
                    <Wifi size={12} /> Wi-Fi / LAN IP
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className={`px-2 py-1 rounded-lg text-[10px] font-black uppercase ${
                    bridgeOnline ? 'bg-emerald-600 text-white' : 'bg-rose-100 text-rose-800'
                  }`}>
                    {checkingBridge ? 'Checking...' : bridgeOnline ? 'Agent Chalu Hai' : 'Agent Band Hai'}
                  </span>
                  <button
                    type="button"
                    onClick={() => checkBridge(cfg.bridgeUrl)}
                    className="p-1.5 bg-white border border-emerald-300 rounded-lg text-emerald-800 cursor-pointer"
                    title="Refresh Status"
                  >
                    <RefreshCw size={13} />
                  </button>
                </div>
              </div>

              {cfg.billTransport === 'os_bridge' ? (
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">
                    Step 2: Apna USB / Installed Printer Chunein
                  </label>
                  {osPrinters.length > 0 ? (
                    <select
                      value={cfg.billPrinterName}
                      onChange={(e) => updateField({ billPrinterName: e.target.value })}
                      className="w-full px-3 py-2 bg-white border border-emerald-300 rounded-xl text-xs font-bold outline-none focus:border-black"
                    >
                      <option value="">-- List se printer chunein --</option>
                      {osPrinters.map((p) => (
                        <option key={p} value={p}>{p}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      placeholder="Printer ka naam (e.g. POS-80 ya EPSON TM-T82)"
                      value={cfg.billPrinterName}
                      onChange={(e) => updateField({ billPrinterName: e.target.value })}
                      className="w-full px-3 py-2 bg-white border border-emerald-300 rounded-xl text-xs font-bold outline-none focus:border-black"
                    />
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">Wi-Fi Printer IP (Slip par likha hoga)</label>
                    <input
                      type="text"
                      placeholder="e.g. 192.168.1.200"
                      value={cfg.billPrinterIp}
                      onChange={(e) => updateField({ billPrinterIp: e.target.value })}
                      className="w-full px-3 py-2 bg-white border border-emerald-300 rounded-xl text-xs font-mono font-bold outline-none focus:border-black"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">Port</label>
                    <input
                      type="number"
                      value={cfg.billPrinterPort}
                      onChange={(e) => updateField({ billPrinterPort: Number(e.target.value) || 9100 })}
                      className="w-full px-3 py-2 bg-white border border-emerald-300 rounded-xl text-xs font-mono font-bold outline-none focus:border-black"
                    />
                  </div>
                </div>
              )}

              {/* Download Agent Steps */}
              <div className="p-2.5 bg-white border border-emerald-200 rounded-xl space-y-2">
                <p className="text-[11px] font-bold text-slate-700">
                  Step 1 (Sirf Counter PC par 1 baar): Dono files download karke ek folder mein rakhein aur Start file par double-click karein:
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={downloadLocalPrintBridgeScript}
                    className="px-3 py-1.5 bg-slate-900 hover:bg-black text-white rounded-xl text-[11px] font-black flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download size={13} />
                    <span>1. Print Agent File</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadBridgeStarterBatch('win')}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[11px] font-black flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download size={13} />
                    <span>2. Windows Start (.bat)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadBridgeStarterBatch('mac')}
                    className="px-3 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-900 rounded-xl text-[11px] font-black flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download size={13} />
                    <span>Mac Start</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeUiMode === 'bluetooth' && (
            <div className="bg-blue-50 border border-blue-200 rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <p className="text-xs font-black text-blue-950">Bluetooth Printer Jodein</p>
                  <p className="text-[11px] text-blue-800">
                    Status: {caps.bleConnected ? `Connected (${caps.bleName || 'Bluetooth Printer'})` : 'Abhi connect nahi hai'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handlePairBluetooth}
                  disabled={!caps.webBluetooth || busyAction === 'ble'}
                  className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black cursor-pointer disabled:opacity-50"
                >
                  {busyAction === 'ble' ? 'Searching...' : '📶 Connect Bluetooth'}
                </button>
              </div>
              {!caps.webBluetooth && (
                <p className="text-[11px] font-bold text-rose-700">
                  Bluetooth ke liye Android Phone ya Laptop par Google Chrome open karein.
                </p>
              )}
            </div>
          )}

          {/* Optional Separate Kitchen KOT Printer (Hidden by default to keep UI super clean) */}
          <div className="border border-slate-200 rounded-2xl p-3 bg-slate-50 space-y-2">
            <label className="flex items-center justify-between cursor-pointer text-xs font-black text-slate-700">
              <span className="flex items-center gap-1.5">
                <ChefHat size={14} className="text-orange-600" />
                Kitchen mein alag KOT printer lagana hai? (Optional)
              </span>
              <input
                type="checkbox"
                checked={showKitchenSplit}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setShowKitchenSplit(checked);
                  if (!checked) updateField({ kotMode: 'same' });
                  else if (cfg.kotMode === 'same') updateField({ kotMode: 'wifi_bridge' });
                }}
                className="w-4 h-4 accent-slate-900"
              />
            </label>

            {showKitchenSplit && (
              <div className="pt-2 border-t border-slate-200 space-y-2">
                <select
                  value={cfg.kotMode}
                  onChange={(e) => updateField({ kotMode: e.target.value })}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-bold"
                >
                  <option value="os_bridge">Kitchen USB / Installed Printer (Agent se)</option>
                  <option value="wifi_bridge">Kitchen Wi-Fi / LAN Printer (IP se)</option>
                  <option value="browser">Normal Browser Print</option>
                </select>
                {cfg.kotMode === 'os_bridge' && (
                  osPrinters.length > 0 ? (
                    <select
                      value={cfg.kotPrinterName}
                      onChange={(e) => updateField({ kotPrinterName: e.target.value })}
                      className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-bold"
                    >
                      <option value="">-- Kitchen Printer Chunein --</option>
                      {osPrinters.map((p) => (
                        <option key={p} value={p}>{p}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      placeholder="Kitchen Printer Name e.g. KITCHEN-80"
                      value={cfg.kotPrinterName}
                      onChange={(e) => updateField({ kotPrinterName: e.target.value })}
                      className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-bold"
                    />
                  )
                )}
                {cfg.kotMode === 'wifi_bridge' && (
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="text"
                      placeholder="Kitchen IP e.g. 192.168.1.205"
                      value={cfg.kotPrinterIp}
                      onChange={(e) => updateField({ kotPrinterIp: e.target.value })}
                      className="col-span-2 px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-mono font-bold"
                    />
                    <input
                      type="number"
                      value={cfg.kotPrinterPort}
                      onChange={(e) => updateField({ kotPrinterPort: Number(e.target.value) || 9100 })}
                      className="px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-mono font-bold"
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 3. Fast Billing Preferences */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-bold text-slate-800">
            <label className="flex items-center justify-between cursor-pointer bg-orange-50 px-3 py-2 rounded-xl border border-orange-200 sm:col-span-2">
              <div>
                <span className="text-orange-950 font-black">⚡ Turbo Speed (Bill Preview Popup Band Rakhein)</span>
                <p className="text-[10px] text-orange-700 font-semibold">Bill bante hi turant naya order lene ke liye ready rahega.</p>
              </div>
              <input
                type="checkbox"
                checked={Boolean(cfg.skipPreviewOnSettle)}
                onChange={(e) => updateField({ skipPreviewOnSettle: e.target.checked })}
                className="w-4 h-4 accent-orange-600"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer bg-slate-50 px-3 py-2 rounded-xl border border-slate-200">
              <span>Bill Bante Hi Auto-Print</span>
              <input
                type="checkbox"
                checked={Boolean(cfg.autoPrintOnSettle)}
                onChange={(e) => updateField({ autoPrintOnSettle: e.target.checked })}
                className="w-4 h-4 accent-slate-900"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer bg-slate-50 px-3 py-2 rounded-xl border border-slate-200">
              <span className="flex items-center gap-1"><DollarSign size={13} className="text-emerald-600" /> Cash Par Drawer Khule</span>
              <input
                type="checkbox"
                checked={Boolean(cfg.openDrawerOnCash)}
                onChange={(e) => updateField({ openDrawerOnCash: e.target.checked })}
                className="w-4 h-4 accent-emerald-600"
              />
            </label>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={handleTestPrint}
            disabled={busyAction === 'test'}
            className="px-4 py-2.5 bg-orange-600 hover:bg-orange-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
          >
            <Printer size={14} />
            <span>{busyAction === 'test' ? 'Printing...' : '🖨️ Test Print Karein'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 bg-slate-900 hover:bg-black text-white rounded-xl text-xs font-black cursor-pointer"
          >
            Done / Close
          </button>
        </div>
      </div>
    </div>
  );
}
