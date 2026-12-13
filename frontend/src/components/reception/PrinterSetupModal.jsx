import React, { useState, useEffect } from 'react';
import {
  Printer, Wifi, Usb, Bluetooth, Cable, Globe, CheckCircle2, AlertCircle,
  X, Download, RefreshCw, Zap, ChefHat, DollarSign
} from 'lucide-react';
import {
  getPrinterConfig,
  savePrinterConfig,
  getHardwareCapabilities,
  connectUsbPrinter,
  connectSerialPrinter,
  connectBluetoothPrinter,
  pingLocalBridge,
  fetchBridgePrinters,
  downloadLocalPrintBridgeScript,
  downloadBridgeStarterBatch
} from '../../utils/thermalPrinter';
import { printThermalTestSlip } from '../../utils/restaurantReceiptPrint';

const TRANSPORT_OPTIONS = [
  {
    id: 'os_bridge',
    title: 'NX Print Agent (Any Installed USB / Wi-Fi Printer)',
    badge: 'Petpooja Std',
    desc: 'Windows/Mac par installed kisi bhi USB, Shared ya Wi-Fi printer par bina popup 0.1s direct print.',
    icon: Zap
  },
  {
    id: 'wifi_bridge',
    title: 'Wi-Fi / LAN Printer (IP:9100 Direct)',
    badge: 'Zero Popup',
    desc: 'Printer ke direct LAN IP (e.g. 192.168.1.200:9100) par NX Print Agent se instant print.',
    icon: Wifi
  },
  {
    id: 'browser',
    title: 'System / Browser Print (+ Chrome Kiosk)',
    badge: 'Zero Install',
    desc: 'Chrome/Edge system print dialog se print (ya --kiosk-printing flag lagakar bina popup chalayein).',
    icon: Globe
  },
  {
    id: 'usb',
    title: 'Direct USB Cable (WebUSB)',
    badge: 'Browser USB',
    desc: 'USB thermal printer ko bina driver seedha Chrome/Edge se pair karein.',
    icon: Usb
  },
  {
    id: 'bluetooth',
    title: 'Bluetooth Wireless (BLE)',
    badge: 'Android / Tab',
    desc: '58mm/80mm portable Bluetooth printer se seedha connect karein.',
    icon: Bluetooth
  },
  {
    id: 'serial',
    title: 'COM / Serial / BT SPP',
    badge: 'Driver COM',
    desc: 'Virtual COM port (USB-Serial ya Bluetooth COM) ke zariye silent print.',
    icon: Cable
  }
];

export default function PrinterSetupModal({ isOpen, onClose, hostel, onConfigUpdated }) {
  const [cfg, setCfg] = useState(getPrinterConfig);
  const [caps, setCaps] = useState(getHardwareCapabilities);
  const [bridgeStatus, setBridgeStatus] = useState({ checking: false, online: false, version: '' });
  const [osPrinters, setOsPrinters] = useState([]);
  const [busyAction, setBusyAction] = useState('');
  const [statusMsg, setStatusMsg] = useState({ type: '', text: '' });

  const refreshCaps = () => setCaps(getHardwareCapabilities());

  const checkBridge = async (url) => {
    setBridgeStatus({ checking: true, online: false, version: '' });
    const res = await pingLocalBridge(url || cfg.bridgeUrl);
    if (res.online) {
      const list = await fetchBridgePrinters(url || cfg.bridgeUrl);
      setOsPrinters(list);
    } else {
      setOsPrinters([]);
    }
    setBridgeStatus({ checking: false, online: res.online, version: res.version || '' });
  };

  useEffect(() => {
    if (!isOpen) return;
    const loaded = getPrinterConfig();
    setCfg(loaded);
    refreshCaps();
    setStatusMsg({ type: '', text: '' });
    if (['os_bridge', 'wifi_bridge'].includes(loaded.billTransport) || ['os_bridge', 'wifi_bridge'].includes(loaded.kotMode)) {
      checkBridge(loaded.bridgeUrl);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const updateField = (patch) => {
    const saved = savePrinterConfig(patch);
    setCfg(saved);
    onConfigUpdated?.(saved);
  };

  const handlePairUsb = async () => {
    setBusyAction('usb');
    setStatusMsg({ type: '', text: '' });
    try {
      const res = await connectUsbPrinter();
      updateField({ billTransport: 'usb' });
      refreshCaps();
      setStatusMsg({ type: 'success', text: `USB Printer connected: ${res.name}` });
    } catch (err) {
      setStatusMsg({ type: 'error', text: err.message });
    } finally {
      setBusyAction('');
    }
  };

  const handlePairSerial = async () => {
    setBusyAction('serial');
    setStatusMsg({ type: '', text: '' });
    try {
      const res = await connectSerialPrinter(cfg.serialBaudRate);
      updateField({ billTransport: 'serial' });
      refreshCaps();
      setStatusMsg({ type: 'success', text: `${res.name} connected (Baud ${cfg.serialBaudRate})` });
    } catch (err) {
      setStatusMsg({ type: 'error', text: err.message });
    } finally {
      setBusyAction('');
    }
  };

  const handlePairBluetooth = async () => {
    setBusyAction('ble');
    setStatusMsg({ type: '', text: '' });
    try {
      const res = await connectBluetoothPrinter();
      updateField({ billTransport: 'bluetooth' });
      refreshCaps();
      setStatusMsg({ type: 'success', text: `Bluetooth connected: ${res.name}` });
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
        setStatusMsg({ type: 'success', text: `Test slip silent printed via ${res.transport.toUpperCase()}!` });
      } else {
        setStatusMsg({
          type: 'info',
          text: res.reason === 'browser_dialog_opened'
            ? 'Browser print dialog khula hai — apna thermal printer select karke print karein.'
            : `Hardware fallback (${res.reason}) -> Browser print dialog khola gaya hai.`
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
      <div className="bg-white w-full max-w-2xl rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-orange-500/20 text-orange-300 rounded-xl">
              <Printer size={20} />
            </div>
            <div>
              <h3 className="text-base font-black">Thermal Printer & Fast Billing Setup</h3>
              <p className="text-[11px] text-slate-300 font-medium">
                Wi-Fi / LAN, USB, Bluetooth BLE & Instant Browser Print Configuration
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
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-2">
            <label className="text-[11px] font-black uppercase tracking-wider text-slate-500">
              1. Paper Roll Size (Saved Permanently)
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: '80mm', title: '80mm (3-inch)', sub: 'Standard POS' },
                { id: '58mm', title: '58mm (2-inch)', sub: 'Mini / Portable' },
                { id: 'a4', title: 'A4 / A5 Page', sub: 'B2B GST Invoice' }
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

          {/* 2. Transport Selection */}
          <div className="space-y-2">
            <label className="text-[11px] font-black uppercase tracking-wider text-slate-500">
              2. Printer Connection Type (Billing Machine)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {TRANSPORT_OPTIONS.map((t) => {
                const Icon = t.icon;
                const active = cfg.billTransport === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      const patch = { billTransport: t.id };
                      if (t.id !== 'browser' && t.id !== 'wifi_server') {
                        patch.skipPreviewOnSettle = true;
                      }
                      updateField(patch);
                      if (t.id === 'wifi_bridge' || t.id === 'os_bridge') checkBridge(cfg.bridgeUrl);
                    }}
                    className={`p-3 rounded-2xl border text-left transition-all cursor-pointer flex items-start gap-2.5 ${
                      active
                        ? 'bg-orange-50/70 border-orange-500 ring-1 ring-orange-400'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className={`p-2 rounded-xl shrink-0 ${active ? 'bg-orange-600 text-white' : 'bg-slate-100 text-slate-700'}`}>
                      <Icon size={16} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-black text-slate-900 truncate">{t.title}</span>
                        <span className={`text-[9px] font-black px-1.5 py-0.5 rounded uppercase shrink-0 ${
                          active ? 'bg-orange-600 text-white' : 'bg-slate-100 text-slate-600'
                        }`}>
                          {t.badge}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 font-medium mt-0.5 leading-snug">{t.desc}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Mode-Specific Controls */}
          {cfg.billTransport === 'os_bridge' && (
            <div className="bg-emerald-50/80 border border-emerald-200 rounded-2xl p-3.5 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <p className="text-xs font-black text-emerald-950">NX Print Agent — Direct Windows/Mac Printer Spooler</p>
                  <p className="text-[11px] text-emerald-800">
                    Bilkul Petpooja Print Service jaisa — Windows/Mac par installed apna printer chunein!
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className={`px-2 py-1 rounded-lg text-[10px] font-black uppercase ${
                    bridgeStatus.online ? 'bg-emerald-600 text-white' : 'bg-rose-100 text-rose-800'
                  }`}>
                    {bridgeStatus.checking ? 'Checking...' : bridgeStatus.online ? `Agent Online (${osPrinters.length} Printers)` : 'Agent Offline'}
                  </span>
                  <button
                    type="button"
                    onClick={() => checkBridge(cfg.bridgeUrl)}
                    className="p-1.5 bg-white border border-emerald-300 rounded-lg text-emerald-800 cursor-pointer"
                    title="Refresh Printers"
                  >
                    <RefreshCw size={13} />
                  </button>
                </div>
              </div>

              {osPrinters.length > 0 ? (
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">Select Installed Billing Printer</label>
                  <select
                    value={cfg.billPrinterName}
                    onChange={(e) => updateField({ billPrinterName: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-emerald-300 rounded-xl text-xs font-bold outline-none focus:border-black"
                  >
                    <option value="">-- Choose Windows / Mac Printer --</option>
                    {osPrinters.map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">Exact Printer Name (Control Panel / System Settings)</label>
                  <input
                    type="text"
                    placeholder="e.g. POS-80 or EPSON TM-T82 Receipt"
                    value={cfg.billPrinterName}
                    onChange={(e) => updateField({ billPrinterName: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-emerald-300 rounded-xl text-xs font-bold outline-none focus:border-black"
                  />
                </div>
              )}

              <div className="p-2.5 bg-white border border-emerald-200 rounded-xl space-y-2">
                <div className="text-[11px] text-slate-700 font-semibold">
                  1-Baar Setup: Dono files ek hi folder mein save karein aur <code className="bg-slate-100 px-1 rounded">start-nx-print-agent.bat</code> double-click karein:
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={downloadLocalPrintBridgeScript}
                    className="px-3 py-1.5 bg-slate-900 hover:bg-black text-white rounded-xl text-[11px] font-black flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download size={13} />
                    <span>1. nx-print-bridge.cjs</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadBridgeStarterBatch('win')}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[11px] font-black flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download size={13} />
                    <span>2. Windows .BAT Starter</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadBridgeStarterBatch('mac')}
                    className="px-3 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-900 rounded-xl text-[11px] font-black flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download size={13} />
                    <span>Mac Starter</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {cfg.billTransport === 'usb' && (
            <div className="bg-indigo-50/70 border border-indigo-200 rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <p className="text-xs font-black text-indigo-950">Direct USB Thermal Printer (WebUSB)</p>
                  <p className="text-[11px] text-indigo-800">
                    Status: {caps.usbConnected ? `Connected (${caps.usbName || 'USB Printer'})` : 'Not Paired yet'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handlePairUsb}
                  disabled={!caps.webUsb || busyAction === 'usb'}
                  className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black cursor-pointer disabled:opacity-50"
                >
                  {busyAction === 'usb' ? 'Pairing...' : caps.usbConnected ? 'Re-Pair USB Printer' : '🔌 Pair USB Printer'}
                </button>
              </div>
              {!caps.webUsb && (
                <p className="text-[11px] font-bold text-rose-700">
                  Is browser mein WebUSB disabled hai — Chrome/Edge use karein ya System/Browser Print mode chunein.
                </p>
              )}
              <p className="text-[10.5px] text-slate-600">
                Tip: Windows par agar USB printer OS spooler se locked ho to &quot;System / Browser Printer + Chrome Kiosk&quot; ya COM/Serial mode sabse smooth chalta hai.
              </p>
            </div>
          )}

          {cfg.billTransport === 'serial' && (
            <div className="bg-indigo-50/70 border border-indigo-200 rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <p className="text-xs font-black text-indigo-950">COM / Serial / Classic Bluetooth Port</p>
                  <p className="text-[11px] text-indigo-800">
                    Status: {caps.serialConnected ? 'COM Port Open & Ready' : 'Not Connected'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={cfg.serialBaudRate}
                    onChange={(e) => updateField({ serialBaudRate: Number(e.target.value) })}
                    className="px-2.5 py-1.5 bg-white border border-indigo-200 rounded-xl text-xs font-bold"
                  >
                    <option value={9600}>9600 Baud</option>
                    <option value={19200}>19200 Baud</option>
                    <option value={38400}>38400 Baud</option>
                    <option value={115200}>115200 Baud</option>
                  </select>
                  <button
                    type="button"
                    onClick={handlePairSerial}
                    disabled={!caps.webSerial || busyAction === 'serial'}
                    className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black cursor-pointer disabled:opacity-50"
                  >
                    {busyAction === 'serial' ? 'Opening...' : '🔌 Select COM Port'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {cfg.billTransport === 'bluetooth' && (
            <div className="bg-blue-50/70 border border-blue-200 rounded-2xl p-3.5 space-y-2">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <p className="text-xs font-black text-blue-950">Wireless Bluetooth Thermal Printer (BLE)</p>
                  <p className="text-[11px] text-blue-800">
                    Status: {caps.bleConnected ? `Connected (${caps.bleName || 'BLE Printer'})` : 'Not Connected'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handlePairBluetooth}
                  disabled={!caps.webBluetooth || busyAction === 'ble'}
                  className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black cursor-pointer disabled:opacity-50"
                >
                  {busyAction === 'ble' ? 'Scanning...' : '📶 Pair Bluetooth Printer'}
                </button>
              </div>
              {!caps.webBluetooth && (
                <p className="text-[11px] font-bold text-rose-700">
                  Web Bluetooth ke liye Android Chrome / Mac Chrome (HTTPS) chahiye.
                </p>
              )}
            </div>
          )}

          {(cfg.billTransport === 'wifi_bridge' || cfg.billTransport === 'wifi_server') && (
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-3.5 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <p className="text-xs font-black text-emerald-950">Wi-Fi / Ethernet LAN Thermal Printer Settings</p>
                  <p className="text-[11px] text-emerald-800">
                    Printer ka self-test page nikal kar uska IP Address (e.g. 192.168.1.200) yahan daalein.
                  </p>
                </div>
                {cfg.billTransport === 'wifi_bridge' && (
                  <div className="flex items-center gap-1.5">
                    <span className={`px-2 py-1 rounded-lg text-[10px] font-black uppercase ${
                      bridgeStatus.online ? 'bg-emerald-600 text-white' : 'bg-rose-100 text-rose-800'
                    }`}>
                      {bridgeStatus.checking ? 'Checking...' : bridgeStatus.online ? 'Bridge Online' : 'Bridge Offline'}
                    </span>
                    <button
                      type="button"
                      onClick={() => checkBridge(cfg.bridgeUrl)}
                      className="p-1.5 bg-white border border-emerald-300 rounded-lg text-emerald-800 cursor-pointer"
                      title="Recheck Bridge"
                    >
                      <RefreshCw size={13} />
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">Printer IP Address</label>
                  <input
                    type="text"
                    placeholder="192.168.1.200"
                    value={cfg.billPrinterIp}
                    onChange={(e) => updateField({ billPrinterIp: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-emerald-300 rounded-xl text-xs font-mono font-bold outline-none focus:border-black"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-600 mb-1">RAW Port</label>
                  <input
                    type="number"
                    value={cfg.billPrinterPort}
                    onChange={(e) => updateField({ billPrinterPort: Number(e.target.value) || 9100 })}
                    className="w-full px-3 py-2 bg-white border border-emerald-300 rounded-xl text-xs font-mono font-bold outline-none focus:border-black"
                  />
                </div>
              </div>

              {cfg.billTransport === 'wifi_bridge' && !bridgeStatus.online && (
                <div className="p-2.5 bg-white border border-emerald-200 rounded-xl flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-[11px] text-slate-700 font-semibold">
                    Counter PC par bina popup ke Wi-Fi print chalane ke liye bridge file download karein aur <code className="bg-slate-100 px-1 rounded">node nx-print-bridge.cjs</code> run karein:
                  </div>
                  <button
                    type="button"
                    onClick={downloadLocalPrintBridgeScript}
                    className="px-3 py-1.5 bg-slate-900 hover:bg-black text-white rounded-xl text-[11px] font-black flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Download size={13} />
                    <span>Download nx-print-bridge.cjs</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {cfg.billTransport === 'browser' && (
            <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-3 text-[11px] text-amber-900 space-y-1">
              <div className="font-black flex items-center gap-1.5">
                <Zap size={14} className="text-amber-600" />
                <span>Pro Tip: Chrome Print Dialog Hamesha Ke Liye Hatane Ka 1-Click Tarika</span>
              </div>
              <p className="font-medium leading-relaxed">
                Windows/Mac Chrome shortcut mein <code className="bg-white px-1.5 py-0.5 rounded border border-amber-300 font-mono">--kiosk-printing</code> flag laga dene par System Printer (USB/Wi-Fi) bina kisi popup ke <strong>0.1 second mein direct bill print</strong> kar deta hai!
              </p>
            </div>
          )}

          {/* 3. Kitchen KOT Separate Printer */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] font-black uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                <ChefHat size={14} className="text-orange-600" />
                3. Kitchen KOT Printer Route
              </span>
              <select
                value={cfg.kotMode}
                onChange={(e) => updateField({ kotMode: e.target.value })}
                className="px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-bold"
              >
                <option value="same">Same as Counter Bill Printer</option>
                <option value="os_bridge">Separate Kitchen USB / OS Printer (via Agent)</option>
                <option value="wifi_bridge">Separate Kitchen Wi-Fi Printer (via Bridge)</option>
                <option value="wifi_server">Separate Kitchen Wi-Fi Printer (Server LAN)</option>
                <option value="browser">Browser Print Dialog</option>
              </select>
            </div>
            {cfg.kotMode === 'os_bridge' && (
              osPrinters.length > 0 ? (
                <select
                  value={cfg.kotPrinterName}
                  onChange={(e) => updateField({ kotPrinterName: e.target.value })}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-bold"
                >
                  <option value="">-- Choose Kitchen Printer --</option>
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
            {(cfg.kotMode === 'wifi_bridge' || cfg.kotMode === 'wifi_server') && (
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

          {/* 4. Automation & Hardware Options */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-slate-50 border border-slate-200 rounded-2xl p-3.5 text-xs font-bold text-slate-800">
            <label className="flex items-center justify-between cursor-pointer bg-orange-50 px-3 py-2 rounded-xl border border-orange-200 sm:col-span-2">
              <div>
                <span className="text-orange-950 font-black">⚡ Turbo Speed Mode (No Bill Preview Popup)</span>
                <p className="text-[10px] text-orange-700 font-semibold">Bill print hote hi turant agle customer ke liye screen ready karein (Petpooja style).</p>
              </div>
              <input
                type="checkbox"
                checked={Boolean(cfg.skipPreviewOnSettle)}
                onChange={(e) => updateField({ skipPreviewOnSettle: e.target.checked })}
                className="w-4 h-4 accent-orange-600"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer bg-white px-3 py-2 rounded-xl border border-slate-200">
              <span>Auto-Print Bill on Settle</span>
              <input
                type="checkbox"
                checked={Boolean(cfg.autoPrintOnSettle)}
                onChange={(e) => updateField({ autoPrintOnSettle: e.target.checked })}
                className="w-4 h-4 accent-slate-900"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer bg-white px-3 py-2 rounded-xl border border-slate-200">
              <span>Auto-Print Kitchen KOT</span>
              <input
                type="checkbox"
                checked={Boolean(cfg.autoPrintKot)}
                onChange={(e) => updateField({ autoPrintKot: e.target.checked })}
                className="w-4 h-4 accent-slate-900"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer bg-white px-3 py-2 rounded-xl border border-slate-200">
              <span>Auto Cut Paper (ESC/POS)</span>
              <input
                type="checkbox"
                checked={Boolean(cfg.autoCut)}
                onChange={(e) => updateField({ autoCut: e.target.checked })}
                className="w-4 h-4 accent-slate-900"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer bg-white px-3 py-2 rounded-xl border border-slate-200">
              <span className="flex items-center gap-1"><DollarSign size={13} className="text-emerald-600" /> Open Cash Drawer (Cash)</span>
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
            <span>{busyAction === 'test' ? 'Printing...' : '🖨️ Test Print'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 bg-slate-900 hover:bg-black text-white rounded-xl text-xs font-black cursor-pointer"
          >
            Save & Close
          </button>
        </div>
      </div>
    </div>
  );
}
