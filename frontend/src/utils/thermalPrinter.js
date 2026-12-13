import { format } from 'date-fns';

const STORAGE_KEY = 'nx_pos_printer_config_v1';
const LOCAL_BRIDGE_URL = 'http://127.0.0.1:9199';

// Common BLE GATT Service & Write Characteristic UUIDs used by 58mm/80mm thermal printers
const BLE_PRINTER_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '0000ae30-0000-1000-8000-00805f9b34fb'
];

// Active in-session hardware handles (survive React re-renders & page navigation)
const liveHandles = {
  usbDevice: null,
  usbEndpointOut: null,
  usbInterfaceNumber: null,
  serialPort: null,
  bleDevice: null,
  bleCharacteristic: null
};

export const DEFAULT_PRINTER_CONFIG = {
  paperWidth: '80mm',         // '80mm' | '58mm' | 'a4'
  billTransport: 'browser',   // 'browser' | 'usb' | 'serial' | 'bluetooth' | 'wifi_bridge' | 'wifi_server'
  billPrinterIp: '',          // e.g. '192.168.1.200'
  billPrinterPort: 9100,
  serialBaudRate: 9600,       // 9600 | 19200 | 38400 | 115200
  kotMode: 'same',            // 'same' | 'browser' | 'wifi_bridge' | 'wifi_server'
  kotPrinterIp: '',
  kotPrinterPort: 9100,
  bridgeUrl: LOCAL_BRIDGE_URL,
  copies: 1,
  autoCut: true,
  openDrawerOnCash: false,
  autoPrintOnSettle: true,
  autoPrintKot: true
};

export function getPrinterConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PRINTER_CONFIG };
    return { ...DEFAULT_PRINTER_CONFIG, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_PRINTER_CONFIG };
  }
}

export function savePrinterConfig(patch) {
  const next = { ...getPrinterConfig(), ...patch };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('nxPrinterConfigChanged', { detail: next }));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function getHardwareCapabilities() {
  return {
    webUsb: typeof navigator !== 'undefined' && 'usb' in navigator,
    webSerial: typeof navigator !== 'undefined' && 'serial' in navigator,
    webBluetooth: typeof navigator !== 'undefined' && 'bluetooth' in navigator,
    usbConnected: Boolean(liveHandles.usbDevice?.opened),
    usbName: liveHandles.usbDevice?.productName || liveHandles.usbDevice?.manufacturerName || '',
    serialConnected: Boolean(liveHandles.serialPort?.writable),
    bleConnected: Boolean(liveHandles.bleDevice?.gatt?.connected && liveHandles.bleCharacteristic),
    bleName: liveHandles.bleDevice?.name || ''
  };
}

// =============================================================================
// 1. PURE BINARY ESC/POS COMMAND BUILDER (Supports 80mm = 48 cols, 58mm = 32 cols)
// =============================================================================
const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

function asciiSafe(str) {
  if (!str) return '';
  return String(str)
    .replace(/₹/g, 'Rs.')
    .replace(/•/g, '-')
    .replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7e\n]/g, ' ');
}

function encodeBytes(str) {
  const clean = asciiSafe(str);
  const out = new Uint8Array(clean.length);
  for (let i = 0; i < clean.length; i++) {
    out[i] = clean.charCodeAt(i) & 0x7f;
  }
  return out;
}

function concatBytes(chunks) {
  const total = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

class EscPosBuilder {
  constructor(cols = 48) {
    this.cols = cols;
    this.chunks = [
      new Uint8Array([ESC, 0x40]),        // ESC @ Initialize printer
      new Uint8Array([ESC, 0x74, 0x00])   // Code page PC437
    ];
  }

  raw(arr) {
    this.chunks.push(new Uint8Array(arr));
    return this;
  }

  align(mode = 'left') {
    const code = mode === 'center' ? 1 : mode === 'right' ? 2 : 0;
    return this.raw([ESC, 0x61, code]);
  }

  bold(on = true) {
    return this.raw([ESC, 0x45, on ? 1 : 0]);
  }

  size(widthMul = 1, heightMul = 1) {
    const w = Math.max(0, Math.min(7, widthMul - 1));
    const h = Math.max(0, Math.min(7, heightMul - 1));
    return this.raw([GS, 0x21, (w << 4) | h]);
  }

  invert(on = true) {
    return this.raw([GS, 0x42, on ? 1 : 0]);
  }

  text(str = '') {
    this.chunks.push(encodeBytes(str));
    return this;
  }

  line(str = '') {
    this.text(str);
    this.chunks.push(new Uint8Array([LF]));
    return this;
  }

  wrappedLine(str = '') {
    const clean = asciiSafe(str).trim();
    if (!clean) return this.line('');
    const maxW = this.cols;
    let remaining = clean;
    while (remaining.length > maxW) {
      let cut = remaining.lastIndexOf(' ', maxW);
      if (cut <= 0) cut = maxW;
      this.line(remaining.slice(0, cut).trimEnd());
      remaining = remaining.slice(cut).trimStart();
    }
    if (remaining) this.line(remaining);
    return this;
  }

  hr(ch = '-') {
    return this.line(ch.repeat(this.cols));
  }

  row(left, right) {
    const l = asciiSafe(left);
    const r = asciiSafe(right);
    const gap = this.cols - l.length - r.length;
    if (gap >= 1) {
      return this.line(l + ' '.repeat(gap) + r);
    }
    const maxL = Math.max(4, this.cols - r.length - 1);
    return this.line(l.slice(0, maxL) + ' ' + r);
  }

  // Native ESC/POS QR Code (Model 2) — works on almost all modern 58mm/80mm printers
  qrCode(data, moduleSize = 5) {
    if (!data) return this;
    const payload = encodeBytes(data);
    const len = payload.length + 3;
    const pL = len & 0xff;
    const pH = (len >> 8) & 0xff;
    this.align('center');
    this.raw([GS, 0x28, 0x6b, 4, 0, 0x31, 0x41, 50, 0]);       // Model 2
    this.raw([GS, 0x28, 0x6b, 3, 0, 0x31, 0x43, moduleSize]);  // Module size 1..16
    this.raw([GS, 0x28, 0x6b, 3, 0, 0x31, 0x45, 48]);          // Error correction L
    this.raw([GS, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30]);      // Store data
    this.chunks.push(payload);
    this.raw([GS, 0x28, 0x6b, 3, 0, 0x31, 0x51, 0x30]);          // Print QR
    this.line('');
    return this;
  }

  feed(lines = 3) {
    return this.raw([ESC, 0x64, Math.max(1, Math.min(10, lines))]);
  }

  cut() {
    return this.raw([GS, 0x56, 0x42, 0x00]); // GS V B 0 (partial cut with feed)
  }

  kickDrawer() {
    return this.raw([ESC, 0x70, 0x00, 0x19, 0xfa]); // RJ11 pin 2 pulse
  }

  build() {
    return concatBytes(this.chunks);
  }
}

function fmtINR(num) {
  return 'Rs.' + (Number(num) || 0).toFixed(2);
}

export function buildReceiptEscPos(order, hostel = null, formatType = '80mm', options = {}) {
  const is58 = formatType === '58mm';
  const cols = is58 ? 32 : 48;
  const b = new EscPosBuilder(cols);

  const hotelName = hostel?.name || 'NX Hotel Restaurant';
  const hotelAddr = hostel?.address || '';
  const hotelPhone = hostel?.contactNumber || '';
  const hotelGst = hostel?.gstin || '';
  const fssai = hostel?.fssaiNumber || '';
  const upiId = hostel?.upiId?.trim() || '';
  const upiPayee = hostel?.upiPayeeName?.trim() || hotelName;
  const dateStr = order.createdAt
    ? format(new Date(order.createdAt), 'dd/MM/yy hh:mm a')
    : format(new Date(), 'dd/MM/yy hh:mm a');

  const items = order.items || [];
  const subtotal = Number(order.subtotal) || Number(order.totalAmount) || 0;
  const discount = Number(order.discount) || 0;
  const taxable = Math.max(0, subtotal - discount);
  const taxAmount = Number(order.taxAmount) || 0;
  const taxPercent = Number(order.taxPercent) || 0;
  const igst = Number(order.igst) || 0;
  const cgst = Number(order.cgst) || (taxAmount > 0 && igst === 0 ? Math.round((taxAmount / 2) * 100) / 100 : 0);
  const sgst = Number(order.sgst) || (taxAmount > 0 && igst === 0 ? Math.round((taxAmount - cgst) * 100) / 100 : 0);
  const grandTotal = Number(order.totalAmount) || Math.round(taxable + taxAmount);

  // Header
  b.align('center').bold(true).size(is58 ? 1 : 2, is58 ? 2 : 2).wrappedLine(hotelName).size(1, 1).bold(false);
  if (hotelAddr) b.wrappedLine(hotelAddr);
  if (hotelPhone) b.line(`Tel: ${hotelPhone}`);
  if (hotelGst) b.bold(true).line(`GSTIN: ${hotelGst}`).bold(false);
  if (fssai) b.line(`FSSAI: ${fssai}`);
  b.hr('-');
  b.bold(true).line(order.isB2B ? 'TAX INVOICE' : 'RETAIL BILL / CASH MEMO').bold(false);
  b.hr('-');

  // Meta
  b.align('left');
  b.row(`Bill: ${order.orderNumber || '-'}`, order.orderType || 'POS');
  b.row(`Date: ${dateStr}`, order.billedBy?.name ? `By:${order.billedBy.name}` : '');
  if (order.tableOrRoom) b.bold(true).line(`Target: ${order.tableOrRoom}`).bold(false);
  if (order.isB2B && order.companyName) {
    b.bold(true).wrappedLine(`M/s: ${order.companyName}`).bold(false);
    if (order.gstin) b.line(`Party GSTIN: ${order.gstin}`);
  } else if (order.guestName && order.guestName !== 'Walk-in Guest') {
    b.row(`Guest: ${order.guestName}`, order.guestPhone || '');
  }

  b.hr('-');
  if (is58) {
    b.bold(true).row('Item', 'Amt').bold(false);
    b.hr('-');
    for (const it of items) {
      const tot = Number(it.total || (it.price * it.quantity)) || 0;
      b.bold(true).wrappedLine(it.name || 'Item').bold(false);
      if (it.notes) b.wrappedLine(`  (${it.notes})`);
      b.row(`  ${it.quantity} x ${(Number(it.price) || 0).toFixed(0)}`, fmtINR(tot));
    }
  } else {
    b.bold(true).line('Item                     Qty   Rate    Amount').bold(false);
    b.hr('-');
    for (const it of items) {
      const name = asciiSafe(it.name || 'Item');
      const qty = String(it.quantity || 1).padStart(3, ' ');
      const rate = (Number(it.price) || 0).toFixed(0).padStart(6, ' ');
      const tot = (Number(it.total || (it.price * it.quantity)) || 0).toFixed(2).padStart(9, ' ');
      if (name.length > 24) {
        b.wrappedLine(name);
        b.line(`${' '.repeat(24)} ${qty} ${rate} ${tot}`);
      } else {
        b.line(`${name.padEnd(24, ' ')} ${qty} ${rate} ${tot}`);
      }
      if (it.notes) b.wrappedLine(`  (${it.notes})`);
    }
  }

  b.hr('-');
  b.row('Subtotal:', fmtINR(subtotal));
  if (discount > 0) b.row('Discount:', `-${fmtINR(discount)}`);
  if (taxAmount > 0) {
    b.row('Taxable:', fmtINR(taxable));
    if (igst > 0) {
      b.row(`IGST (${taxPercent}%):`, `+${fmtINR(igst)}`);
    } else {
      b.row(`CGST (${(taxPercent / 2).toFixed(1)}%):`, `+${fmtINR(cgst)}`);
      b.row(`SGST (${(taxPercent / 2).toFixed(1)}%):`, `+${fmtINR(sgst)}`);
    }
  }

  b.hr('=');
  b.bold(true).size(1, 2).row('NET PAYABLE:', fmtINR(grandTotal)).size(1, 1).bold(false);
  b.hr('=');

  b.align('center').bold(true);
  if (order.paymentStatus === 'Charged to Room') {
    b.wrappedLine(`CHARGED TO ${order.tableOrRoom || 'ROOM FOLIO'}`);
  } else if (order.paymentStatus === 'Pending') {
    b.wrappedLine(`RUNNING CHECK - DUE ${fmtINR(grandTotal)}`);
  } else if (order.paymentMethod === 'Split' && Array.isArray(order.paymentBreakdown) && order.paymentBreakdown.length > 0) {
    b.wrappedLine(`PAID SPLIT: ${order.paymentBreakdown.map(x => `${x.method} ${x.amount}`).join(' + ')}`);
  } else {
    b.wrappedLine(`PAID VIA ${String(order.paymentMethod || 'CASH').toUpperCase()}`);
  }
  b.bold(false);

  if (upiId && grandTotal > 0 && order.paymentStatus !== 'Paid') {
    const upiNote = `${order.tableOrRoom || order.orderType || 'POS'} - ${order.orderNumber || ''}`;
    const upiUrl = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(upiPayee)}&am=${grandTotal.toFixed(2)}&cu=INR&tn=${encodeURIComponent(upiNote)}`;
    b.line('');
    b.qrCode(upiUrl, is58 ? 4 : 5);
    b.line(`Scan & Pay ${fmtINR(grandTotal)} (${upiId})`);
  }

  b.hr('-');
  b.bold(true).line('THANK YOU! VISIT AGAIN').bold(false);
  b.line('GST SAC: 996331');
  b.line('NX Hotel • NexisparkX');
  b.feed(is58 ? 4 : 3);
  if (options.autoCut !== false) b.cut();
  if (options.openDrawer) b.kickDrawer();
  return b.build();
}

export function buildKotEscPos(order, hostel = null, formatType = '80mm', options = {}) {
  const is58 = formatType === '58mm';
  const cols = is58 ? 32 : 48;
  const b = new EscPosBuilder(cols);
  const hotelName = hostel?.name || 'NX Kitchen';
  const target = order.tableOrRoom || (order.orderType === 'Quick Counter' ? 'COUNTER' : order.orderType || 'KITCHEN');
  const dateStr = order.createdAt
    ? format(new Date(order.createdAt), 'dd/MM/yy hh:mm a')
    : format(new Date(), 'dd/MM/yy hh:mm a');

  b.align('center').bold(true).invert(true).size(2, 1).line('  KITCHEN KOT  ').size(1, 1).invert(false);
  b.line(hotelName);
  b.hr('=');
  b.size(2, 2).wrappedLine(target).size(1, 1);
  b.hr('=');
  b.align('left').bold(false);
  b.row(`KOT #: ${order.orderNumber || '-'}`, order.orderType || 'KOT');
  b.line(`Time: ${dateStr}`);
  if (order.notes) b.bold(true).wrappedLine(`NOTE: ${order.notes}`).bold(false);
  b.hr('-');

  for (const it of (order.items || [])) {
    b.bold(true).size(1, 2).row(it.name || 'Item', `x${it.quantity || 1}`).size(1, 1).bold(false);
    if (it.notes) b.wrappedLine(`  >> ${it.notes}`);
  }

  b.hr('-');
  b.align('center').line('NX Hotel KOT • NexisparkX');
  b.feed(4);
  if (options.autoCut !== false) b.cut();
  return b.build();
}

export function buildTestSlipEscPos(formatType = '80mm', label = 'PRINTER CONNECTION OK') {
  const is58 = formatType === '58mm';
  const b = new EscPosBuilder(is58 ? 32 : 48);
  b.align('center').bold(true).size(2, 2).line('NX HOTEL POS').size(1, 1);
  b.line(label);
  b.hr('-');
  b.bold(false);
  b.line(`Paper Width : ${formatType.toUpperCase()}`);
  b.line(`Time        : ${format(new Date(), 'dd/MM/yy hh:mm:ss a')}`);
  b.line('Print Engine: Direct ESC/POS');
  b.hr('-');
  b.line('Powered by NexisparkX');
  b.feed(4);
  b.cut();
  return b.build();
}

// =============================================================================
// 2. HARDWARE PAIRING & AUTO-RECONNECT HELPERS
// =============================================================================
export async function connectUsbPrinter() {
  if (!('usb' in navigator)) {
    throw new Error('Is browser mein WebUSB supported nahi hai. Chrome ya Edge desktop use karein.');
  }
  const device = await navigator.usb.requestDevice({ filters: [] });
  await openUsbDevice(device);
  savePrinterConfig({ billTransport: 'usb' });
  return { name: device.productName || device.manufacturerName || 'USB Thermal Printer' };
}

async function openUsbDevice(device) {
  if (!device.opened) await device.open();
  if (device.configuration === null && device.configurations.length > 0) {
    await device.selectConfiguration(device.configurations[0].configurationValue);
  }
  const ifaceList = device.configuration?.interfaces || [];
  let chosenIface = null;
  let chosenEp = null;

  // Prefer USB Printer Class (interfaceClass === 7)
  for (const iface of ifaceList) {
    for (const alt of iface.alternates) {
      const epOut = alt.endpoints.find(ep => ep.direction === 'out' && ep.type === 'bulk')
        || alt.endpoints.find(ep => ep.direction === 'out');
      if (epOut && (alt.interfaceClass === 7 || !chosenIface)) {
        chosenIface = iface;
        chosenEp = epOut;
        if (alt.interfaceClass === 7) break;
      }
    }
    if (chosenIface?.alternates?.some(a => a.interfaceClass === 7)) break;
  }

  if (!chosenIface || !chosenEp) {
    throw new Error('USB printer bulk-OUT endpoint nahi mila. Serial/COM ya Browser mode try karein.');
  }
  await device.claimInterface(chosenIface.interfaceNumber);
  liveHandles.usbDevice = device;
  liveHandles.usbInterfaceNumber = chosenIface.interfaceNumber;
  liveHandles.usbEndpointOut = chosenEp.endpointNumber;
}

export async function connectSerialPrinter(baudRate = 9600) {
  if (!('serial' in navigator)) {
    throw new Error('Is browser mein Web Serial supported nahi hai. Chrome ya Edge use karein.');
  }
  const port = await navigator.serial.requestPort();
  if (!port.writable) {
    await port.open({ baudRate: Number(baudRate) || 9600 });
  }
  liveHandles.serialPort = port;
  savePrinterConfig({ billTransport: 'serial', serialBaudRate: Number(baudRate) || 9600 });
  return { name: 'Serial / COM Thermal Printer' };
}

export async function connectBluetoothPrinter() {
  if (!('bluetooth' in navigator)) {
    throw new Error('Web Bluetooth sirf Chrome (Android / macOS / Windows HTTPS) par chalta hai.');
  }
  const device = await navigator.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: BLE_PRINTER_SERVICES
  });
  const server = await device.gatt.connect();
  const services = await server.getPrimaryServices();
  let writeChar = null;
  for (const svc of services) {
    try {
      const chars = await svc.getCharacteristics();
      writeChar = chars.find(c => c.properties.writeWithoutResponse) || chars.find(c => c.properties.write);
      if (writeChar) break;
    } catch {
      // Skip restricted GATT services
    }
  }
  if (!writeChar) {
    throw new Error('Bluetooth printer mein writable print service nahi mili.');
  }
  liveHandles.bleDevice = device;
  liveHandles.bleCharacteristic = writeChar;
  savePrinterConfig({ billTransport: 'bluetooth' });
  return { name: device.name || 'Bluetooth Thermal Printer' };
}

// Re-attach previously authorized USB / Serial devices cleanly without user prompt
async function ensureUsbReady() {
  if (liveHandles.usbDevice?.opened && liveHandles.usbEndpointOut != null) return true;
  if (!('usb' in navigator)) return false;
  const devices = await navigator.usb.getDevices();
  if (devices.length === 0) return false;
  await openUsbDevice(devices[0]);
  return true;
}

async function ensureSerialReady(baudRate = 9600) {
  if (liveHandles.serialPort?.writable) return true;
  if (!('serial' in navigator)) return false;
  const ports = await navigator.serial.getPorts();
  if (ports.length === 0) return false;
  if (!ports[0].writable) {
    await ports[0].open({ baudRate: Number(baudRate) || 9600 });
  }
  liveHandles.serialPort = ports[0];
  return true;
}

function uint8ToBase64(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

// =============================================================================
// 3. RAW TRANSPORT DISPATCHERS
// =============================================================================
async function sendBytesUsb(bytes) {
  const ready = await ensureUsbReady();
  if (!ready) throw new Error('USB printer connected nahi hai.');
  await liveHandles.usbDevice.transferOut(liveHandles.usbEndpointOut, bytes);
}

async function sendBytesSerial(bytes, baudRate) {
  const ready = await ensureSerialReady(baudRate);
  if (!ready) throw new Error('COM/Serial printer connected nahi hai.');
  const writer = liveHandles.serialPort.writable.getWriter();
  try {
    await writer.write(bytes);
  } finally {
    writer.releaseLock();
  }
}

async function sendBytesBluetooth(bytes) {
  if (!liveHandles.bleDevice?.gatt?.connected || !liveHandles.bleCharacteristic) {
    if (liveHandles.bleDevice) {
      await liveHandles.bleDevice.gatt.connect();
    } else {
      throw new Error('Bluetooth printer paired nahi hai.');
    }
  }
  const ch = liveHandles.bleCharacteristic;
  const mtu = 100;
  for (let i = 0; i < bytes.length; i += mtu) {
    const slice = bytes.slice(i, i + mtu);
    if (ch.properties.writeWithoutResponse && ch.writeValueWithoutResponse) {
      await ch.writeValueWithoutResponse(slice);
    } else {
      await ch.writeValue(slice);
    }
    await new Promise(r => setTimeout(r, 12));
  }
}

async function sendBytesWifiBridge(bytes, { bridgeUrl, host, port = 9100 }) {
  const url = `${(bridgeUrl || LOCAL_BRIDGE_URL).replace(/\/$/, '')}/print-raw`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      host: String(host || '').trim(),
      port: Number(port) || 9100,
      dataBase64: uint8ToBase64(bytes)
    })
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok || !json.success) {
    throw new Error(json.message || 'Local Print Bridge se printer unreachable hai.');
  }
}

async function sendBytesWifiServer(bytes, { host, port = 9100, apiBase, token }) {
  const base = (apiBase || import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001').replace(/\/$/, '');
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const resp = await fetch(`${base}/api/restaurant/print/raw`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      host: String(host || '').trim(),
      port: Number(port) || 9100,
      dataBase64: uint8ToBase64(bytes)
    })
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok || !json.success) {
    throw new Error(json.message || 'Server se Wi-Fi/LAN printer tak packet nahi pahuncha.');
  }
}

export async function dispatchRawEscPos(bytes, transport, cfg = getPrinterConfig(), isKot = false) {
  const host = isKot ? (cfg.kotPrinterIp || cfg.billPrinterIp) : cfg.billPrinterIp;
  const port = isKot ? (cfg.kotPrinterPort || cfg.billPrinterPort || 9100) : (cfg.billPrinterPort || 9100);
  const token = (() => {
    try { return localStorage.getItem('token') || ''; } catch { return ''; }
  })();

  if (transport === 'usb') return sendBytesUsb(bytes);
  if (transport === 'serial') return sendBytesSerial(bytes, cfg.serialBaudRate);
  if (transport === 'bluetooth') return sendBytesBluetooth(bytes);
  if (transport === 'wifi_bridge') return sendBytesWifiBridge(bytes, { bridgeUrl: cfg.bridgeUrl, host, port });
  if (transport === 'wifi_server') return sendBytesWifiServer(bytes, { host, port, token });
  throw new Error(`Unsupported raw transport: ${transport}`);
}

/**
 * Attempts direct silent ESC/POS print if configured; returns { printedDirectly: boolean, error?: string }.
 */
export async function tryDirectThermalPrint({ kind = 'receipt', order, hostel, formatType, isTest = false }) {
  const cfg = getPrinterConfig();
  const isKot = kind === 'kot';
  const effectiveTransport = isKot && cfg.kotMode !== 'same' ? cfg.kotMode : cfg.billTransport;

  if (!effectiveTransport || effectiveTransport === 'browser') {
    return { printedDirectly: false, reason: 'browser_mode' };
  }

  const width = formatType || cfg.paperWidth || '80mm';
  if (width === 'a4') {
    return { printedDirectly: false, reason: 'a4_mode' };
  }

  const openDrawer = !isKot && !isTest && Boolean(cfg.openDrawerOnCash) && String(order?.paymentMethod || '').toLowerCase() === 'cash';
  const bytes = isTest
    ? buildTestSlipEscPos(width, 'TEST PRINT SUCCESSFUL')
    : isKot
      ? buildKotEscPos(order, hostel, width, { autoCut: cfg.autoCut })
      : buildReceiptEscPos(order, hostel, width, { autoCut: cfg.autoCut, openDrawer });

  const copies = isKot ? 1 : Math.max(1, Math.min(3, Number(cfg.copies) || 1));
  try {
    for (let c = 0; c < copies; c++) {
      await dispatchRawEscPos(bytes, effectiveTransport, cfg, isKot);
    }
    return { printedDirectly: true, transport: effectiveTransport };
  } catch (err) {
    console.warn(`[ThermalPrinter] Direct ${effectiveTransport} failed, caller will fallback:`, err.message);
    return { printedDirectly: false, transport: effectiveTransport, error: err.message };
  }
}

export async function pingLocalBridge(bridgeUrl = LOCAL_BRIDGE_URL) {
  try {
    const resp = await fetch(`${bridgeUrl.replace(/\/$/, '')}/health`, { method: 'GET' });
    if (!resp.ok) return { online: false };
    const data = await resp.json().catch(() => ({}));
    return { online: true, ...data };
  } catch {
    return { online: false };
  }
}

// =============================================================================
// 4. DOWNLOADABLE 1-FILE ZERO-DEPENDENCY LOCAL PRINT BRIDGE (Windows / Mac)
// =============================================================================
export function downloadLocalPrintBridgeScript() {
  const scriptContent = `#!/usr/bin/env node
/**
 * NX Hotel Local Thermal Print Bridge (Zero dependencies)
 * Runs on Reception Counter PC (Windows / macOS / Linux)
 * Enables 100% silent instant printing to ANY Wi-Fi / Ethernet LAN Printer (IP:9100)
 * Run: node nx-print-bridge.cjs
 */
const http = require('http');
const net = require('net');

const PORT = Number(process.env.NX_BRIDGE_PORT || 9199);

function isPrivateOrLocalIp(host) {
  const h = String(host || '').trim();
  if (h === '127.0.0.1' || h === 'localhost') return true;
  const m = /^(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})$/.exec(h);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (a === 10 || a === 127) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: true, service: 'nx-print-bridge', version: '1.0.0' }));
  }

  if (req.method === 'POST' && req.url === '/print-raw') {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 1024 * 1024) req.destroy();
    });
    req.on('end', () => {
      try {
        const { host, port = 9100, dataBase64 } = JSON.parse(body || '{}');
        if (!isPrivateOrLocalIp(host)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, message: 'Valid local LAN Printer IP required (e.g. 192.168.1.200)' }));
        }
        const buf = Buffer.from(String(dataBase64 || ''), 'base64');
        const sock = new net.Socket();
        let finished = false;
        const done = (status, payload) => {
          if (finished) return;
          finished = true;
          try { sock.destroy(); } catch {}
          res.writeHead(status, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(payload));
        };
        sock.setTimeout(4000);
        sock.on('error', err => done(502, { success: false, message: 'Printer error: ' + err.message }));
        sock.on('timeout', () => done(504, { success: false, message: 'Printer timeout (check Wi-Fi/LAN cable)' }));
        sock.connect(Number(port) || 9100, host, () => {
          sock.write(buf, () => {
            sock.end(() => done(200, { success: true, bytes: buf.length }));
          });
        });
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, message: e.message }));
      }
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ success: false, message: 'Not found' }));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('[NX Print Bridge] Running silently on http://127.0.0.1:' + PORT);
  console.log('[NX Print Bridge] Ready for Wi-Fi / LAN 9100 ESC/POS printers!');
});
`;
  const blob = new Blob([scriptContent], { type: 'application/javascript' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'nx-print-bridge.cjs';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
