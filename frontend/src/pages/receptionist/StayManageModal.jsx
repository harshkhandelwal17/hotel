import React, { useState, useEffect, useCallback, Suspense } from 'react';
import { createPortal } from 'react-dom';
import axios from 'axios';
import { format, addDays, addHours } from 'date-fns';
import { X, Receipt, Plus, Wallet, ArrowRightLeft, CalendarPlus, Printer, Trash2, LogOut, AlertCircle, CheckCircle2, Phone, Edit3, Image as ImageIcon, Eye, FileText, MessageSquare, Building2, RotateCw, RotateCcw, Sparkles, Crop, PlusCircle } from 'lucide-react';
import { printInvoice } from '../../utils/invoice';
import { printCancellationVoucher } from '../../utils/cancellationVoucherPrint';
import { getStayWhatsAppUrl } from '../../utils/whatsapp';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../../components/ui/Toast';
import InvoiceModal from '../../components/InvoiceModal';
import MergedCorporateInvoiceModal from '../../components/MergedCorporateInvoiceModal';
import GuestRegistrationCardModal from '../../components/reception/GuestRegistrationCardModal';
import GroupCheckoutModal from '../../components/reception/GroupCheckoutModal';
import DynamicUpiQr from '../../components/DynamicUpiQr';
import PaymentMethodSelector, { validateSplitPayment, buildSplitPayments } from '../../components/common/PaymentMethodSelector';
import { compressImage } from '../../utils/imageCompression';
import { getFullImageUrl } from '../../utils/imageUrl';
import { apiCache } from '../../utils/apiCache';
import { autoEnhanceIdDocument, rotateCanvas, loadImage, canvasToFile } from '../../utils/documentEnhancer';
import DocumentCropModal from '../../components/common/DocumentCropModal';
import { lazyWithRetry } from '../../utils/lazyWithRetry';

const GroupManageModal = lazyWithRetry(() => import('../../components/reception/GroupManageModal'));

const API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:5001';

const toDateTimeLocal = (d) => {
  if (!d) return '';
  const date = new Date(d);
  if (isNaN(date.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const TABS = [
  { key: 'bill', label: 'Bill', icon: Receipt },
  { key: 'charge', label: 'Add Charge', icon: Plus },
  { key: 'pay', label: 'Payment', icon: Wallet },
  { key: 'room', label: 'Change Room', icon: ArrowRightLeft },
  { key: 'extend', label: 'Extend', icon: CalendarPlus },
  { key: 'edit', label: 'Edit Details', icon: Edit3 },
];

const StayManageModal = ({ stay: initialStay, onClose, onChanged, onCheckout, variant = 'modal', initialTab = 'bill' }) => {
  const { isHindi } = useLanguage();
  const toast = useToast();

  const [tab, setTab] = useState(initialTab || 'bill');
  const [stay, setStay] = useState(initialStay);
  const [payments, setPayments] = useState(initialStay?.payments || []);
  const [loadingPayments, setLoadingPayments] = useState(!initialStay?.payments);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
  const [isMergedModalOpen, setIsMergedModalOpen] = useState(false);
  const [isGroupCheckoutOpen, setIsGroupCheckoutOpen] = useState(false);
  const [groupManageTab, setGroupManageTab] = useState(null);
  const [activeStaysList, setActiveStaysList] = useState([]);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteMode, setDeleteMode] = useState('full');
  const [isDeleting, setIsDeleting] = useState(false);

  // 🚫 CANCELLATION & REFUND STATE
  const [showRefundModal, setShowRefundModal] = useState(false);
  const [isRefunding, setIsRefunding] = useState(false);
  const [cancellationSuccessData, setCancellationSuccessData] = useState(null);
  const [refundForm, setRefundForm] = useState({
    refundAmount: 0,
    cancellationCharge: 0,
    refundPaymentMethod: 'Cash',
    cancellationReason: '',
    markRoomDirty: false // BY DEFAULT UNCHECKED!
  });

  const openRefundModal = () => {
    const paid = Math.max(0, Number(stay.paidAmount) || 0);
    setRefundForm({
      refundAmount: paid,
      cancellationCharge: 0,
      refundPaymentMethod: 'Cash',
      cancellationReason: isHindi ? 'अतिथि का व्यक्तिगत कारण / कमरा नहीं लिया' : 'Guest emergency / cancelled room',
      markRoomDirty: false // BY DEFAULT UNCHECKED!
    });
    setShowRefundModal(true);
  };

  const handleProcessRefund = async () => {
    const refundAmt = Math.max(0, Number(refundForm.refundAmount) || 0);
    const cancelCharge = Math.max(0, Number(refundForm.cancellationCharge) || 0);
    const totalPaid = Math.max(0, Number(stay.paidAmount) || 0);

    if (refundAmt > totalPaid + 0.01) {
      toast({
        message: isHindi
          ? `रिफंड राशि (₹${refundAmt}) कुल भुगतान (₹${totalPaid}) से अधिक नहीं हो सकती`
          : `Refund amount (₹${refundAmt}) cannot exceed total paid amount (₹${totalPaid})`,
        type: 'error'
      });
      return;
    }

    setIsRefunding(true);
    try {
      const res = await axios.post(`${API}/api/stays/${stay._id}/cancel-refund`, {
        cancellationReason: refundForm.cancellationReason || (isHindi ? 'अतिथि निरस्तीकरण' : 'Guest cancellation'),
        refundAmount: refundAmt,
        cancellationCharge: cancelCharge,
        refundPaymentMethod: refundForm.refundPaymentMethod,
        markRoomDirty: Boolean(refundForm.markRoomDirty)
      });

      if (res.data?.success) {
        setShowRefundModal(false);
        // Custom in-app modal instead of browser popups!
        setCancellationSuccessData({
          stay,
          refundAmount: refundAmt,
          cancellationCharge: cancelCharge,
          refundPaymentMethod: refundForm.refundPaymentMethod,
          cancellationReason: refundForm.cancellationReason,
          receptionistName: stay.createdBy?.name || 'Receptionist',
          message: res.data.message
        });
        toast({
          message: isHindi ? 'बुकिंग सफलतापूर्वक रद्द कर दी गई' : 'Booking cancelled successfully',
          type: 'success'
        });
      }
    } catch (err) {
      toast({
        message: (isHindi ? 'रद्द करने में त्रुटि: ' : 'Cancellation failed: ') + (err.response?.data?.message || err.message),
        type: 'error'
      });
    } finally {
      setIsRefunding(false);
    }
  };

  const handleDeleteStay = async () => {
    setIsDeleting(true);
    try {
      const res = await axios.delete(`${API}/api/stays/${stay._id}?mode=${deleteMode}`);
      if (res.data?.success) {
        toast({
          message: res.data.message || (isHindi ? 'बुकिंग सफलतापूर्वक हटाई गई' : 'Stay deleted successfully'),
          type: 'success'
        });
        setShowDeleteModal(false);
        if (onChanged) onChanged();
        onClose();
      }
    } catch (err) {
      toast({
        message: (isHindi ? 'हटाने में त्रुटि: ' : 'Delete failed: ') + (err.response?.data?.message || err.message),
        type: 'error'
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleOpenMergedModal = async () => {
    setIsMergedModalOpen(true);
    try {
      const hostelId = stay.hostel?._id || stay.hostel;
      const res = await axios.get(`${API}/api/stays?status=Active${hostelId ? `&hostel=${hostelId}` : ''}`);
      if (res.data?.data) {
        setActiveStaysList(res.data.data);
      }
    } catch (_) {}
  };

  // Lock background scrolling while modal is open
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = 'unset';
    };
  }, []);

  // Keyboard shortcut listener (1-6 for tabs, Esc to close)
  useEffect(() => {
    const handleModalKeyDown = (e) => {
      // Don't trigger if user is typing in form inputs
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.target.isContentEditable) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const tabKeys = TABS.map(t => t.key);
      const keyNum = parseInt(e.key, 10);
      if (!isNaN(keyNum) && keyNum >= 1 && keyNum <= tabKeys.length) {
        e.preventDefault();
        setTab(tabKeys[keyNum - 1]);
        return;
      }
      if (e.key === 'Escape' && !isInvoiceModalOpen) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleModalKeyDown);
    return () => window.removeEventListener('keydown', handleModalKeyDown);
  }, [onClose, isInvoiceModalOpen]);

  // charge form
  const [pendingCharges, setPendingCharges] = useState([]);
  // payment form
  const [payForm, setPayForm] = useState({
    amount: '',
    paymentMethod: 'Cash',
    splitBreakdown: { cash: '', upi: '', card: '' },
    notes: ''
  });
  // shift form
  const [rooms, setRooms] = useState([]);
  const [shiftForm, setShiftForm] = useState({ newRoomId: '', priceAdjustment: '', reason: '' });
  // extend form
  const [extendForm, setExtendForm] = useState({
    extendDays: 1,
    extendHours: 0,
    additionalRent: '',
    extensionPayment: '',
    paymentMethod: 'Cash',
    splitBreakdown: { cash: '', upi: '', card: '' }
  });

  // edit form (fixes mistakes in guest, timings, rent)
  const [editForm, setEditForm] = useState({
    fullName: '',
    mobileNumber: '',
    idProofType: 'Aadhaar',
    idProofNumber: '',
    idProofImage: '',
    idProofImageBack: '',
    address: '',
    checkInDate: '',
    expectedCheckOutDate: '',
    actualCheckOutDate: '',
    totalAmount: '',
    occupants: 1,
    commissionTo: '',
    commissionPhone: '',
    commissionAmount: ''
  });
  const [uploadingFront, setUploadingFront] = useState(false);
  const [uploadingBack, setUploadingBack] = useState(false);
  const [editPayments, setEditPayments] = useState([]);
  const [newPaymentForm, setNewPaymentForm] = useState({
    amount: '',
    paymentMethod: 'Cash',
    splitBreakdown: { cash: '', upi: '', card: '' },
    notes: ''
  });
  const [showAddPaymentRow, setShowAddPaymentRow] = useState(false);
  const [showGrcModal, setShowGrcModal] = useState(false);
  const [showIdProofModal, setShowIdProofModal] = useState(false);
  const [cropModalData, setCropModalData] = useState({ isOpen: false, side: 'front', imageSrc: '' });
  const [stayNotes, setStayNotes] = useState(initialStay.notes || '');
  const [isEditingNotes, setIsEditingNotes] = useState(false);
  const [savingNotes, setSavingNotes] = useState(false);
  const [groupSummary, setGroupSummary] = useState(null);
  const [groupStaysList, setGroupStaysList] = useState([]);

  const fetchGroupSummary = useCallback(async (gId) => {
    if (!gId) {
      setGroupSummary(null);
      setGroupStaysList([]);
      return;
    }
    try {
      const res = await axios.get(`${API}/api/stays/group/${gId}`);
      if (res.data?.data?.summary) {
        setGroupSummary(res.data.data.summary);
      }
      if (Array.isArray(res.data?.data?.stays)) {
        setGroupStaysList(res.data.data.stays);
      }
    } catch (e) {
      // quiet fallback
    }
  }, []);

  useEffect(() => {
    if (stay?.groupId) {
      fetchGroupSummary(stay.groupId);
    }
  }, [stay?.groupId, fetchGroupSummary]);

  const reload = useCallback(async () => {
    try {
      const res = await axios.get(`${API}/api/stays/${initialStay._id}`);
      const freshStay = res.data?.data?.stay || res.data?.data;
      setStay(freshStay);
      setStayNotes(freshStay?.notes || '');
      setPayments(res.data?.data?.payments || []);
      if (freshStay?.groupId) {
        fetchGroupSummary(freshStay.groupId);
      }
    } catch (e) {
      console.warn('Reload stay error:', e);
    } finally {
      setLoadingPayments(false);
    }
  }, [initialStay._id, fetchGroupSummary]);

  const handleSaveNotes = async () => {
    setSavingNotes(true);
    try {
      await axios.put(`${API}/api/stays/${stay._id}`, { notes: stayNotes });
      flash('Stay notes updated successfully');
      setIsEditingNotes(false);
      reload();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to update notes');
    } finally {
      setSavingNotes(false);
    }
  };

  useEffect(() => { reload().catch(() => {}); }, [reload]);

  useEffect(() => {
    const hostelRef = stay?.hostel?._id || stay?.hostel || initialStay?.hostel?._id || initialStay?.hostel;
    if (tab !== 'room' || rooms.length || !hostelRef) return;
    axios.get(`${API}/api/rooms?hostel=${hostelRef}`)
      .then(res => setRooms(res.data.data))
      .catch(() => setError('Could not load rooms'));
  }, [tab, rooms.length, stay?.hostel, initialStay?.hostel]);

  const flash = (msg) => { setSuccess(msg); setError(''); setTimeout(() => setSuccess(''), 3000); };

  const run = async (fn, okMsg, optimisticPatch = null) => {
    setBusy(true); setError('');
    try {
      const res = await fn();
      const updatedDoc = res?.data?.data?.stay || (res?.data?.data?.totalAmount !== undefined ? res.data.data : null);
      if (updatedDoc && updatedDoc._id) {
        setStay((prev) => {
          if (!prev) return updatedDoc;
          return {
            ...prev,
            ...updatedDoc,
            guest: typeof updatedDoc.guest === 'object' && updatedDoc.guest !== null ? updatedDoc.guest : prev.guest,
            coGuests: Array.isArray(updatedDoc.coGuests) && typeof updatedDoc.coGuests[0] === 'object' ? updatedDoc.coGuests : prev.coGuests,
            room: typeof updatedDoc.room === 'object' && updatedDoc.room !== null ? updatedDoc.room : prev.room,
            hostel: typeof updatedDoc.hostel === 'object' && updatedDoc.hostel !== null ? updatedDoc.hostel : prev.hostel,
            createdBy: typeof updatedDoc.createdBy === 'object' && updatedDoc.createdBy !== null ? updatedDoc.createdBy : prev.createdBy
          };
        });
      } else if (typeof optimisticPatch === 'function') {
        setStay((prev) => (prev ? optimisticPatch(prev) : prev));
      }
      // Refresh full populated stay + payments quietly in background, and keep parent lists silky smooth!
      reload().catch(() => {});
      apiCache.invalidate('stays');
      apiCache.invalidate('rooms');
      apiCache.invalidate('dashboard');
      apiCache.invalidate('payments');
      apiCache.invalidate('reports');
      onChanged && onChanged();
      flash(okMsg);
      return true;
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Something went wrong');
      return false;
    } finally { setBusy(false); }
  };

  useEffect(() => {
    if (stay) {
      setEditForm({
        fullName: stay.guest?.fullName || '',
        mobileNumber: stay.guest?.mobileNumber || '',
        idProofType: stay.guest?.idProofType || 'Aadhaar',
        idProofNumber: stay.guest?.idProofNumber || '',
        idProofImage: stay.guest?.idProofImage || '',
        idProofImageBack: stay.guest?.idProofImageBack || '',
        address: stay.guest?.address || '',
        checkInDate: toDateTimeLocal(stay.checkInDate),
        expectedCheckOutDate: toDateTimeLocal(stay.expectedCheckOutDate),
        actualCheckOutDate: toDateTimeLocal(stay.actualCheckOutDate),
        totalAmount: stay.totalAmount ?? '',
        occupants: stay.occupants || 1,
        commissionTo: stay.commissionTo || '',
        commissionPhone: stay.commissionPhone || '',
        commissionAmount: stay.commissionAmount || ''
      });
    }
  }, [stay]);

  useEffect(() => {
    if (payments) {
      setEditPayments(
        payments.map(p => ({
          _id: p._id,
          amount: p.amount ?? '',
          paymentMethod: p.paymentMethod || 'Cash',
          notes: p.notes || '',
          paymentDate: p.paymentDate
        }))
      );
    }
  }, [payments]);

  const handleUploadImage = async (file, side) => {
    if (!file) return;
    try {
      if (side === 'front') setUploadingFront(true);
      else setUploadingBack(true);

      const compressed = await compressImage(file);
      const fd = new FormData();
      fd.append('image', compressed);
      const res = await axios.post(`${API}/api/upload`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      const resolved = getFullImageUrl(res.data.url);
      setEditForm(prev => ({
        ...prev,
        [side === 'front' ? 'idProofImage' : 'idProofImageBack']: resolved
      }));
      flash(`✅ ${side === 'front' ? 'Front' : 'Back'} photo uploaded & cleaned! Click Save to apply.`);
    } catch (err) {
      setError(`Failed to upload ${side} image: ` + (err.response?.data?.message || err.message));
    } finally {
      if (side === 'front') setUploadingFront(false);
      else setUploadingBack(false);
    }
  };

  const handleQuickRotate = async (side, deg = 90) => {
    const imageSrc = side === 'front' ? editForm.idProofImage : editForm.idProofImageBack;
    if (!imageSrc) return;
    try {
      if (side === 'front') setUploadingFront(true);
      else setUploadingBack(true);

      const img = await loadImage(getFullImageUrl(imageSrc));
      const baseCanvas = document.createElement('canvas');
      baseCanvas.width = img.naturalWidth || img.width;
      baseCanvas.height = img.naturalHeight || img.height;
      const bCtx = baseCanvas.getContext('2d');
      bCtx.drawImage(img, 0, 0);

      const rotCanvas = rotateCanvas(baseCanvas, deg);
      const res = await canvasToFile(rotCanvas, 'rotated_id.jpg', 0.92);
      const fd = new FormData();
      fd.append('image', res.file);
      const uploadRes = await axios.post(`${API}/api/upload`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      const resolved = getFullImageUrl(uploadRes.data.url);
      setEditForm(prev => ({
        ...prev,
        [side === 'front' ? 'idProofImage' : 'idProofImageBack']: resolved
      }));
      flash(`✅ Rotated ${side.toUpperCase()} ID! Click Save to apply.`);
    } catch (err) {
      setError('Failed to rotate: ' + err.message);
    } finally {
      if (side === 'front') setUploadingFront(false);
      else setUploadingBack(false);
    }
  };

  const handleApplyCropResult = async (file, dataUrl) => {
    const side = cropModalData.side;
    try {
      if (side === 'front') setUploadingFront(true);
      else setUploadingBack(true);

      const fd = new FormData();
      fd.append('image', file);
      const uploadRes = await axios.post(`${API}/api/upload`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      const resolved = getFullImageUrl(uploadRes.data.url);
      setEditForm(prev => ({
        ...prev,
        [side === 'front' ? 'idProofImage' : 'idProofImageBack']: resolved
      }));
      flash(`✨ Enhanced & cleaned ${side.toUpperCase()} ID! Click Save to apply.`);
    } catch (err) {
      setError('Failed to save cropped image: ' + err.message);
    } finally {
      if (side === 'front') setUploadingFront(false);
      else setUploadingBack(false);
    }
  };

  const handleDeletePayment = async (paymentId, index) => {
    if (!paymentId) {
      setEditPayments(prev => prev.filter((_, i) => i !== index));
      return;
    }
    if (!window.confirm('Are you sure you want to delete this payment record? This will adjust the stay balance.')) return;
    await run(async () => {
      await axios.delete(`${API}/api/payments/${paymentId}`);
    }, 'Payment deleted successfully');
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    await run(async () => {
      const payload = {
        checkInDate: editForm.checkInDate ? new Date(editForm.checkInDate).toISOString() : undefined,
        expectedCheckOutDate: editForm.expectedCheckOutDate ? new Date(editForm.expectedCheckOutDate).toISOString() : undefined,
        actualCheckOutDate: editForm.actualCheckOutDate ? new Date(editForm.actualCheckOutDate).toISOString() : undefined,
        totalAmount: Number(editForm.totalAmount) || 0,
        occupants: Number(editForm.occupants) || 1,
        commissionTo: editForm.commissionTo,
        commissionPhone: editForm.commissionPhone || '',
        commissionAmount: Number(editForm.commissionAmount) || 0,
        guestData: {
          fullName: editForm.fullName,
          mobileNumber: editForm.mobileNumber,
          idProofType: editForm.idProofType,
          idProofNumber: editForm.idProofNumber,
          idProofImage: editForm.idProofImage,
          idProofImageBack: editForm.idProofImageBack,
          address: editForm.address
        },
        payments: editPayments.map(p => ({
          _id: p._id,
          amount: Number(p.amount) || 0,
          paymentMethod: p.paymentMethod || 'Cash',
          notes: p.notes
        })),
        newPayment: Number(newPaymentForm.amount) > 0 ? {
          amount: Number(newPaymentForm.amount),
          paymentMethod: newPaymentForm.paymentMethod || 'Cash',
          splitPayments: buildSplitPayments(newPaymentForm.paymentMethod, Number(newPaymentForm.amount), newPaymentForm.splitBreakdown, 'Recorded via Edit'),
          notes: newPaymentForm.notes || 'Recorded via Edit'
        } : undefined
      };
      await axios.put(`${API}/api/stays/${stay._id}`, payload);
      setNewPaymentForm({ amount: '', paymentMethod: 'Cash', splitBreakdown: { cash: '', upi: '', card: '' }, notes: '' });
      setShowAddPaymentRow(false);
    }, '✅ Entry & Payment details updated successfully!');
  };

  const displayPaid = (stay.isGroupStay || stay.groupId)
    ? Math.min(Number(stay.paidAmount) || 0, Number(stay.totalAmount) || 0)
    : (Number(stay.paidAmount) || 0);
  const balance = Math.max(0, (Number(stay.totalAmount) || 0) - displayPaid);
  const chargesTotal = (stay.charges || []).reduce((s, c) => s + c.amount, 0);
  const roomRent = Math.max(0, stay.totalAmount - chargesTotal);
  const isOpen = ['Active', 'Checkout Due', 'Overdue'].includes(stay.status);

  const submitPendingCharges = async () => {
    const validCharges = pendingCharges.filter(c => c.description?.trim() && Number(c.rate) > 0);
    if (validCharges.length === 0) {
      setError('Please enter a valid description and amount for at least one item');
      return;
    }
    const ok = await run(() => axios.post(`${API}/api/stays/${stay._id}/charges`, {
      charges: validCharges
    }), 'Charges added to bill');
    if (ok) { setPendingCharges([]); setTab('bill'); }
  };

  const removeCharge = (id) => {
    if (!window.confirm('Remove this charge from the bill?')) return;
    run(() => axios.delete(`${API}/api/stays/${stay._id}/charges/${id}`), 'Charge removed');
  };

  const addPayment = async (e) => {
    e.preventDefault();
    const payAmt = Number(payForm.amount) || 0;
    if (payForm.paymentMethod === 'Mixed' && payAmt > 0) {
      const valRes = validateSplitPayment(payForm.paymentMethod, payAmt, payForm.splitBreakdown);
      if (!valRes.isValid) {
        setError(valRes.error);
        return;
      }
    }

    const ok = await run(() => axios.post(`${API}/api/stays/${stay._id}/payments`, {
      amount: payAmt,
      paymentMethod: payForm.paymentMethod,
      splitPayments: buildSplitPayments(payForm.paymentMethod, payAmt, payForm.splitBreakdown, 'Payment'),
      notes: payForm.notes
    }), 'Payment recorded');
    if (ok) {
      setPayForm({ amount: '', paymentMethod: 'Cash', splitBreakdown: { cash: '', upi: '', card: '' }, notes: '' });
      setTab('bill');
    }
  };

  const shiftRoom = async (e) => {
    e.preventDefault();
    const ok = await run(() => axios.post(`${API}/api/stays/${stay._id}/shift`, {
      newRoomId: shiftForm.newRoomId,
      priceAdjustment: Number(shiftForm.priceAdjustment) || 0,
      reason: shiftForm.reason
    }), 'Room changed successfully');
    if (ok) {
      setShiftForm({ newRoomId: '', priceAdjustment: '', reason: '' });
      setRooms([]); // refresh availability next time
      setTab('bill');
    }
  };

  const extend = async (e) => {
    e.preventDefault();
    const newDate = addHours(addDays(new Date(stay.expectedCheckOutDate), Number(extendForm.extendDays) || 0), Number(extendForm.extendHours) || 0);
    const extPay = Number(extendForm.extensionPayment) || 0;

    if (extendForm.paymentMethod === 'Mixed' && extPay > 0) {
      const valRes = validateSplitPayment(extendForm.paymentMethod, extPay, extendForm.splitBreakdown);
      if (!valRes.isValid) {
        setError(valRes.error);
        return;
      }
    }

    const ok = await run(() => axios.post(`${API}/api/stays/${stay._id}/extend`, {
      newCheckOutDate: newDate.toISOString(),
      additionalRent: Number(extendForm.additionalRent) || 0,
      extensionPayment: extPay,
      paymentMethod: extendForm.paymentMethod,
      splitPayments: buildSplitPayments(extendForm.paymentMethod, extPay, extendForm.splitBreakdown, 'Extension Payment')
    }), 'Stay extended');
    if (ok) setTab('bill');
  };

  const freeRooms = rooms.filter(r => r.status === 'Active' && !r.isOccupied && r._id !== (stay.room?._id || stay.room));
  const inputCls = 'w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-semibold text-gray-900 focus:ring-2 focus:ring-black outline-none';
  const labelCls = 'block text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1.5';
  const btnCls = 'w-full py-3 bg-black text-white font-bold rounded-xl disabled:opacity-50 active:scale-95 transition-all';

  const isDrawer = variant === 'drawer';

  return createPortal(
    <div
      className={
        isDrawer
          ? 'fixed inset-0 bg-slate-950/55 backdrop-blur-xs z-[9999] flex justify-end'
          : 'fixed inset-0 bg-gray-900/60 backdrop-blur-sm z-[9999] overflow-y-auto'
      }
      onClick={onClose}
    >
      <div
        className={
          isDrawer
            ? 'h-full w-full sm:max-w-xl lg:max-w-2xl xl:max-w-[780px] flex flex-col'
            : 'min-h-full flex items-end sm:items-center justify-center p-0 sm:p-4 md:p-6 text-center sm:text-left'
        }
      >
        <div
          className={
            isDrawer
              ? 'bg-white h-full w-full flex flex-col shadow-2xl border-l border-slate-200 text-left overflow-hidden animate-in slide-in-from-right duration-200'
              : 'bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl w-full max-w-2xl sm:max-w-3xl lg:max-w-4xl flex flex-col my-0 sm:my-8 max-h-[92dvh] sm:max-h-[88vh] overflow-hidden border border-gray-100 text-left'
          }
          onClick={e => e.stopPropagation()}
        >
        {/* Header */}
        <div className={`px-5 py-3.5 sm:py-4 border-b border-slate-200/80 flex justify-between items-center shrink-0 gap-3 ${isDrawer ? 'bg-slate-950 text-white' : 'bg-white'}`}>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className={`text-lg sm:text-xl font-black truncate ${isDrawer ? 'text-white' : 'text-gray-900'}`}>
                {stay.guest?.fullName || 'Guest Details'}
              </h2>
              <span className={`px-2.5 py-0.5 text-xs font-black rounded-lg shrink-0 ${
                isDrawer
                  ? 'bg-white/15 text-emerald-300 border border-white/15'
                  : 'bg-indigo-50 border border-indigo-200 text-indigo-700'
              }`}>
                Room {stay.room?.roomNumber}
              </span>
              {isOpen && new Date(stay.expectedCheckOutDate) < new Date() && (
                <span className="px-2 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-black uppercase">
                  Overdue
                </span>
              )}
              {stay.status === 'Checked Out' && (
                <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-black uppercase">
                  Checked Out
                </span>
              )}
            </div>
            <div className={`flex flex-wrap items-center gap-2 text-xs font-semibold mt-1.5 ${isDrawer ? 'text-slate-300' : 'text-gray-500'}`}>
              {stay.guest?.mobileNumber && (
                <>
                  <span className="font-mono">{stay.guest.mobileNumber}</span>
                  <a
                    href={`tel:${stay.guest.mobileNumber}`}
                    className="inline-flex items-center gap-1 text-emerald-700 hover:text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2 py-0.5 rounded-md font-bold text-[11px] active:scale-95 transition-all"
                    title={`Call ${stay.guest?.fullName}`}
                  >
                    <Phone size={11} className="stroke-[2.5]" /> Call
                  </a>
                  <a
                    href={getStayWhatsAppUrl(stay, 'bill') || `https://wa.me/${stay.guest.mobileNumber.replace(/\D/g, '')}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-emerald-800 hover:text-emerald-900 bg-emerald-100/90 hover:bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded-md font-bold text-[11px] active:scale-95 transition-all cursor-pointer"
                    title="Send Bill & Summary to Guest on WhatsApp"
                  >
                    <MessageSquare size={11} className="stroke-[2.5]" /> WhatsApp Bill
                  </a>
                  <a
                    href={getStayWhatsAppUrl(stay, 'welcome') || `https://wa.me/${stay.guest.mobileNumber.replace(/\D/g, '')}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-indigo-700 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-2 py-0.5 rounded-md font-bold text-[11px] active:scale-95 transition-all cursor-pointer"
                    title="Send Welcome Greeting to Guest on WhatsApp"
                  >
                    <span>👋 Welcome</span>
                  </a>
                  <span>&bull;</span>
                </>
              )}
              <span>{format(new Date(stay.checkInDate), 'dd MMM, hh:mm a')} &rarr; {format(new Date(stay.expectedCheckOutDate), 'dd MMM, hh:mm a')}</span>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {(stay.guest?.idProofImage || stay.guest?.idProofImageBack) && (
              <button
                type="button"
                onClick={() => setShowIdProofModal(true)}
                className="hidden sm:flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 px-3 py-1.5 rounded-xl transition-all active:scale-95 shadow-2xs cursor-pointer"
                title="View Guest ID Proof Images"
              >
                <ImageIcon size={14} /> ID Proof
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowGrcModal(true)}
              className="hidden sm:flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-3 py-1.5 rounded-xl transition-all active:scale-95 shadow-2xs"
              title="Print Guest Registration Card (GRC)"
            >
              <FileText size={14} /> GRC Card
            </button>
            {isOpen && (
              <button
                type="button"
                onClick={openRefundModal}
                className="flex items-center gap-1.5 text-xs font-bold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 px-2.5 py-1.5 rounded-xl transition-all active:scale-95 shadow-2xs cursor-pointer"
                title="Cancel Booking & Refund to Guest (रोकड़ बही में रिफंड एंट्री)"
              >
                <RotateCcw size={13} className="text-amber-700" />
                <span className="hidden xl:inline">Cancel &amp; Refund</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowDeleteModal(true)}
              className="flex items-center gap-1.5 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-2.5 py-1.5 rounded-xl transition-all active:scale-95 shadow-2xs cursor-pointer"
              title="Delete or cancel accidental entry"
            >
              <Trash2 size={13} className="text-rose-600" />
              <span className="hidden xl:inline">Delete Entry</span>
            </button>
            <button 
              type="button" 
              onClick={onClose} 
              className={`p-2 rounded-full transition-colors cursor-pointer ${
                isDrawer
                  ? 'text-slate-300 hover:text-white hover:bg-white/10'
                  : 'text-gray-400 hover:text-gray-700 hover:bg-gray-100'
              }`}
              title="Close (Esc)"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex overflow-x-auto border-b border-gray-200 px-3 bg-gray-50/60 no-scrollbar shrink-0">
          {TABS.map(t => {
            const Icon = t.icon;
            const disabled = !isOpen && t.key !== 'bill' && t.key !== 'pay' && t.key !== 'edit';
            return (
              <button key={t.key} disabled={disabled} onClick={() => { setTab(t.key); setError(''); }}
                className={`flex items-center gap-1.5 px-3.5 py-3 text-xs font-bold whitespace-nowrap border-b-2 transition-all disabled:opacity-30 ${tab === t.key ? 'border-black text-black bg-white shadow-2xs rounded-t-lg' : 'border-transparent text-gray-500 hover:text-gray-900'}`}>
                <Icon size={14} /> {t.label}
              </button>
            );
          })}
        </div>

        <div className="p-5 overflow-y-auto flex-1 min-h-0 space-y-4">
          {error && <div className="p-3 bg-red-50 border border-red-100 text-red-600 rounded-xl text-sm font-medium flex items-center gap-2"><AlertCircle size={16} /> {error}</div>}
          {success && <div className="p-3 bg-green-50 border border-green-100 text-green-700 rounded-xl text-sm font-bold flex items-center gap-2"><CheckCircle2 size={16} /> {success}</div>}

          {/* OTA BOOKING SOURCE BANNER */}
          {stay.bookingSource && stay.bookingSource !== 'Direct' && stay.bookingSource !== 'Walk-in' && (
            <div className="bg-gradient-to-r from-orange-50 via-amber-50 to-slate-50 border border-orange-200 rounded-2xl p-3 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5">
                <span className="w-2.5 h-2.5 rounded-full bg-orange-500 animate-pulse"></span>
                <div>
                  <span className="font-black text-slate-900 uppercase tracking-wide">
                    {stay.bookingSource} Reservation
                  </span>
                  {stay.bookingNumber && (
                    <span className="ml-2 font-mono font-bold text-slate-600 bg-white px-2 py-0.5 rounded border border-orange-200">
                      ID: #{stay.bookingNumber}
                    </span>
                  )}
                </div>
              </div>
              {stay.otaMetadata?.paymentStatus && (
                <span className="text-[10px] font-black uppercase px-2.5 py-1 bg-white text-emerald-800 rounded-md border border-emerald-200 shadow-2xs">
                  {stay.otaMetadata.paymentStatus}
                </span>
              )}
            </div>
          )}

          {/* GROUP BOOKING MASTER FOLIO BANNER */}
          {stay.groupId && (
            <div className="bg-gradient-to-r from-purple-500/10 via-indigo-500/10 to-blue-500/10 border border-purple-200 rounded-2xl p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-purple-600 text-white rounded-xl shadow-xs">
                    <Building2 size={16} />
                  </div>
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-purple-100 text-purple-900 border border-purple-200">
                        Group Folio
                      </span>
                      <span className="text-xs font-black text-slate-900">
                        {stay.groupName || 'Group Booking'}
                      </span>
                      <span className="text-xs font-bold text-purple-700">
                        ({stay.groupTotalRooms || 'Multi'} Rooms)
                      </span>
                    </div>
                    <p className="text-[10px] font-bold text-slate-500 mt-0.5">
                      Ref ID: <span className="font-mono text-slate-700">{stay.groupId}</span>
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {isOpen && (
                    <>
                      <button
                        type="button"
                        onClick={() => setGroupManageTab('extend')}
                        className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black rounded-xl transition-all shadow-xs flex items-center gap-1.5 cursor-pointer active:scale-95"
                      >
                        <CalendarPlus size={13} />
                        <span>Extend All</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setGroupManageTab('add_rooms')}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl transition-all shadow-xs flex items-center gap-1.5 cursor-pointer active:scale-95"
                      >
                        <PlusCircle size={13} />
                        <span>+ Add Rooms</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setGroupManageTab('edit')}
                        className="px-3 py-1.5 bg-slate-900 hover:bg-black text-white text-xs font-black rounded-xl transition-all shadow-xs flex items-center gap-1.5 cursor-pointer active:scale-95"
                      >
                        <Edit3 size={13} />
                        <span>Edit Group</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsMergedModalOpen(true)}
                    className="px-3 py-1.5 bg-purple-600 hover:bg-purple-700 text-white text-xs font-black rounded-xl transition-all shadow-xs flex items-center gap-1.5 cursor-pointer active:scale-95"
                  >
                    <FileText size={13} />
                    <span>Master Group Bill</span>
                  </button>
                  {isOpen && (
                    <button
                      type="button"
                      onClick={() => setIsGroupCheckoutOpen(true)}
                      className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-black rounded-xl transition-all shadow-xs flex items-center gap-1.5 cursor-pointer active:scale-95"
                    >
                      <CheckCircle2 size={13} />
                      <span>Group Checkout</span>
                    </button>
                  )}
                </div>
              </div>

              {groupSummary && (
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-purple-200/80 text-xs">
                  <div className="flex items-center gap-3 flex-wrap">
                    <span className="font-bold text-slate-600">Group Total ({groupSummary.roomCount || stay.groupTotalRooms || 0} Rooms): <strong className="text-slate-900">₹{groupSummary.totalStayAmount}</strong></span>
                    <span>•</span>
                    <span className="font-bold text-emerald-700">Total Paid: <strong>₹{groupSummary.totalPaid}</strong></span>
                    <span>•</span>
                    <span className={`font-bold ${groupSummary.balanceDue > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                      Group Due: <strong>₹{groupSummary.balanceDue}</strong>
                    </span>
                  </div>
                  <span className="text-[10px] font-black text-purple-800 bg-white px-2 py-0.5 rounded-md border border-purple-200 shrink-0">
                    This Room: ₹{stay.totalAmount}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* ---------------- BILL ---------------- */}
          {tab === 'bill' && (
            <>
              {/* Mews-Style 1-Tap Front Desk Quick Actions */}
              {isOpen && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => { setTab('pay'); setError(''); }}
                    className="px-3 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-xs font-bold flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                  >
                    <Wallet size={14} className="text-emerald-700" />
                    <span>Collect Pay</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setTab('charge'); setError(''); }}
                    className="px-3 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-xs font-bold flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                  >
                    <Plus size={14} className="text-amber-700" />
                    <span>Add Charge</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setTab('extend'); setError(''); }}
                    className="px-3 py-2.5 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-900 text-xs font-bold flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                  >
                    <CalendarPlus size={14} className="text-blue-700" />
                    <span>Extend Stay</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setTab('room'); setError(''); }}
                    className="px-3 py-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-900 text-xs font-bold flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                  >
                    <ArrowRightLeft size={14} className="text-indigo-700" />
                    <span>Shift Room</span>
                  </button>
                </div>
              )}

              {/* GST & INVOICE STATUS STRIP */}
              <div className="flex items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded-2xl mb-3 text-xs">
                <div className="flex items-center gap-2.5">
                  <span className={`w-2.5 h-2.5 rounded-full ${stay.gstApplied ? 'bg-blue-600 ring-2 ring-blue-100' : 'bg-slate-400'}`}></span>
                  <div>
                    <span className="font-extrabold text-gray-900">
                      {stay.gstApplied ? `GST Tax Invoice (${stay.gstRate || 12}%)` : 'Standard Non-GST Bill'}
                    </span>
                    <p className="text-[10px] text-gray-500 font-medium">
                      {stay.gstApplied ? (stay.hostel?.gstin ? `GSTIN: ${stay.hostel.gstin}` : 'GST Applied') : 'Flat rate / Clean receipt (No GST)'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button 
                    type="button" 
                    onClick={() => setIsInvoiceModalOpen(true)}
                    className="px-3 py-1.5 bg-white border border-gray-200 hover:bg-gray-100 text-indigo-600 hover:text-indigo-800 font-extrabold rounded-xl transition-all shadow-2xs flex items-center gap-1.5 active:scale-95 text-xs"
                  >
                    <Eye size={13} /> View / Customize Bill
                  </button>
                  <button 
                    type="button" 
                    onClick={handleOpenMergedModal}
                    className="px-3 py-1.5 bg-slate-900 hover:bg-black text-white font-extrabold rounded-xl transition-all shadow-2xs flex items-center gap-1.5 active:scale-95 text-xs"
                    title="Merge with other rooms into a single corporate tax invoice"
                  >
                    <Building2 size={13} className="text-emerald-400" /> Merge Rooms Bill
                  </button>
                </div>
              </div>

              {/* ── BILL BREAKDOWN ── */}
              <div className="rounded-2xl border border-gray-200 overflow-hidden text-sm">
                <div className="flex justify-between items-center p-3 bg-gray-50/70">
                  <span className="text-gray-500 font-semibold text-xs uppercase tracking-wider">Room Rent</span>
                  <span className="font-black">₹{roomRent.toLocaleString('en-IN')}</span>
                </div>
                {(stay.charges || []).map(c => (
                  <div key={c._id} className="flex justify-between items-center p-3 border-t border-gray-100 hover:bg-amber-50/40 transition-colors group">
                    <div>
                      <p className="font-semibold text-gray-800">{c.description}{c.quantity > 1 ? ` ×${c.quantity}` : ''}</p>
                      <p className="text-[11px] text-gray-400">{c.category} &bull; {format(new Date(c.date), 'dd MMM, hh:mm a')}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-black text-amber-700">₹{c.amount}</span>
                      {isOpen && <button onClick={() => removeCharge(c._id)} className="text-gray-200 hover:text-red-500 group-hover:text-gray-400 transition-colors"><Trash2 size={14} /></button>}
                    </div>
                  </div>
                ))}
                {(stay.charges || []).length > 0 && (
                  <div className="flex justify-between items-center p-3 border-t border-gray-200 bg-gray-50/50">
                    <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">Extra Charges</span>
                    <span className="font-black text-amber-700">+₹{chargesTotal.toLocaleString('en-IN')}</span>
                  </div>
                )}
                <div className="flex justify-between items-center p-4 border-t-2 border-gray-200 bg-white">
                  <span className="font-black text-gray-900">Total Bill</span>
                  <span className="font-black text-lg text-gray-900">₹{(Number(stay?.totalAmount) || 0).toLocaleString('en-IN')}</span>
                </div>
              </div>

              {/* ── PAYMENT STATUS CARD ── */}
              <div className={`rounded-2xl border-2 p-4 space-y-3 ${balance > 0 ? 'border-red-200 bg-red-50/40' : 'border-emerald-200 bg-emerald-50/40'}`}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className={`w-2.5 h-2.5 rounded-full ${balance > 0 ? 'bg-red-500 animate-pulse' : 'bg-emerald-500'}`} />
                    <span className={`text-xs font-black uppercase tracking-wider ${balance > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                      {balance > 0 ? 'Balance Due' : 'Fully Paid ✓'}
                    </span>
                  </div>
                  <span className={`text-2xl font-black ${balance > 0 ? 'text-red-600' : 'text-emerald-600'}`}>
                    ₹{balance.toLocaleString('en-IN')}
                  </span>
                </div>

                {/* Payment Progress Bar */}
                {stay.totalAmount > 0 && (
                  <div>
                    <div className="flex justify-between text-[11px] font-bold text-gray-500 mb-1.5">
                      <span>Paid: ₹{displayPaid.toLocaleString('en-IN')}</span>
                      <span>{Math.round((displayPaid / stay.totalAmount) * 100)}% collected</span>
                    </div>
                    <div className="w-full h-2 bg-gray-200 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${balance > 0 ? 'bg-gradient-to-r from-orange-400 to-red-500' : 'bg-gradient-to-r from-emerald-400 to-green-500'}`}
                        style={{ width: `${Math.min(100, Math.round((displayPaid / stay.totalAmount) * 100))}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Quick Pay button when balance > 0 */}
                {balance > 0 && isOpen && (
                  <button
                    type="button"
                    onClick={() => { setTab('pay'); setError(''); }}
                    className="w-full py-2.5 bg-gradient-to-r from-emerald-500 to-green-600 hover:from-emerald-600 hover:to-green-700 text-white rounded-xl font-black text-sm flex items-center justify-center gap-2 shadow-sm transition-all active:scale-[0.98] cursor-pointer"
                  >
                    <Wallet size={15} /> Record Payment of ₹{balance.toLocaleString('en-IN')}
                  </button>
                )}
              </div>

              {loadingPayments ? (
                <div className="p-3 bg-gray-50 rounded-xl border border-gray-200/60 flex items-center gap-2.5 text-xs text-gray-500 font-bold animate-pulse">
                  <div className="w-3.5 h-3.5 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
                  <span>Loading payment records...</span>
                </div>
              ) : payments.length > 0 ? (
                <div className="rounded-2xl border border-gray-200 overflow-hidden">
                  <div className="flex justify-between items-center px-4 py-2.5 bg-gray-50 border-b border-gray-200">
                    <p className="text-xs font-black uppercase tracking-wider text-gray-500">💳 Payment Log</p>
                    <button
                      type="button"
                      onClick={() => setTab('edit')}
                      className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 size={11} /> Edit
                    </button>
                  </div>
                  <div className="divide-y divide-gray-100">
                    {payments.map((p, idx) => (
                      <div key={p._id} className="flex justify-between items-center px-4 py-2.5 hover:bg-gray-50/60 transition-colors">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="text-xs font-bold text-gray-400 w-4 shrink-0">#{idx + 1}</span>
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider shrink-0 ${
                            p.paymentMethod === 'Cash' ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' :
                            p.paymentMethod === 'UPI' ? 'bg-purple-100 text-purple-800 border border-purple-200' :
                            p.paymentMethod === 'Card' ? 'bg-blue-100 text-blue-800 border border-blue-200' :
                            p.paymentMethod === 'Khata' ? 'bg-amber-100 text-amber-800 border border-amber-200' :
                            p.paymentMethod === 'Wallet' ? 'bg-teal-100 text-teal-800 border border-teal-200' :
                            'bg-gray-100 text-gray-700 border border-gray-200'
                          }`}>
                            {p.paymentMethod}
                          </span>
                          <span className="text-xs text-gray-500 font-medium truncate">
                            {format(new Date(p.paymentDate), 'dd MMM, hh:mm a')}
                            {p.notes && <span className="text-gray-400 italic ml-1">• {p.notes}</span>}
                          </span>
                        </div>
                        <span className="text-emerald-700 font-black text-sm shrink-0">₹{Number(p.amount).toLocaleString('en-IN')}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {stay.roomHistory?.length > 0 && (
                <div>
                  <p className={labelCls}>Room Changes</p>
                  <div className="space-y-1.5">
                    {stay.roomHistory.map(h => (
                      <div key={h._id} className="text-xs font-semibold text-gray-600 bg-indigo-50 rounded-lg px-3 py-2">
                        {h.fromRoomNumber} → {h.toRoomNumber} &bull; {format(new Date(h.date), 'dd MMM, hh:mm a')}
                        {h.reason ? ` • ${h.reason}` : ''}{h.priceAdjustment ? ` • ₹${h.priceAdjustment > 0 ? '+' : ''}${h.priceAdjustment}` : ''}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Stay Notes & Special Requests */}
              <div className="bg-amber-50/60 border border-amber-200/80 rounded-2xl p-3.5 space-y-2">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-black uppercase tracking-wider text-amber-950">📝 Stay Notes & Special Requests</span>
                  </div>
                  {!isEditingNotes ? (
                    <button
                      type="button"
                      onClick={() => setIsEditingNotes(true)}
                      className="text-[11px] font-black text-amber-800 hover:text-black underline cursor-pointer"
                    >
                      {stay.notes ? 'Edit Note' : '+ Add Note'}
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => { setIsEditingNotes(false); setStayNotes(stay.notes || ''); }}
                        className="text-[10px] font-bold px-2 py-0.5 rounded bg-white text-gray-600 border border-gray-200 hover:bg-gray-50 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingNotes}
                        onClick={handleSaveNotes}
                        className="text-[10px] font-black px-2.5 py-0.5 rounded bg-black text-white hover:bg-gray-800 active:scale-95 disabled:opacity-50 cursor-pointer"
                      >
                        {savingNotes ? 'Saving...' : 'Save'}
                      </button>
                    </div>
                  )}
                </div>

                {!isEditingNotes ? (
                  <p className="text-xs text-gray-800 font-medium whitespace-pre-wrap leading-relaxed">
                    {stay.notes || <span className="text-gray-400 italic">No notes recorded (e.g. Car number, special request, early morning wake-up call, luggage tag)</span>}
                  </p>
                ) : (
                  <textarea
                    rows={2}
                    value={stayNotes}
                    onChange={e => setStayNotes(e.target.value)}
                    placeholder="Enter special requests, vehicle number, luggage token, wake-up calls..."
                    className="w-full bg-white border border-amber-300 rounded-xl p-2.5 text-xs font-medium text-gray-900 focus:outline-none focus:ring-1 focus:ring-black shadow-2xs"
                  />
                )}
              </div>
            </>
          )}

          {/* ---------------- ADD CHARGE ---------------- */}
          {tab === 'charge' && (
            <div className="space-y-4">
              {/* Quick Preset Add-on Chips */}
              <div>
                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1.5">Quick Add-on Presets</p>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { name: '🧺 Guest Laundry', rate: 100 },
                    { name: '💧 Water Bottle', rate: 20 },
                    { name: '☕ Tea / Coffee', rate: 30 },
                    { name: '🍽️ Room Service Food', rate: 150 },
                    { name: '🚗 Taxi / Cab Fare', rate: 200 },
                    { name: '🧼 Extra Linen / Towel', rate: 50 },
                  ].map(preset => (
                    <button
                      type="button"
                      key={preset.name}
                      onClick={() => setPendingCharges([...pendingCharges, { description: preset.name, rate: preset.rate }])}
                      className="px-2.5 py-1.5 bg-gray-100 hover:bg-black hover:text-white rounded-lg text-xs font-bold text-gray-700 transition-all active:scale-95 flex items-center gap-1 shadow-2xs"
                    >
                      <span>{preset.name}</span>
                      <span className="opacity-60 text-[10px]">₹{preset.rate}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3 mt-2">
                <div className="flex justify-between items-center">
                  <p className={labelCls}>Items to Add</p>
                  <button type="button" onClick={() => setPendingCharges([...pendingCharges, { description: '', rate: '' }])}
                    className="text-[10px] font-bold text-blue-600 bg-blue-50 px-2 py-1 rounded-md flex items-center gap-1 hover:bg-blue-100">
                    <Plus size={12} /> Add Item
                  </button>
                </div>
                
                {pendingCharges.map((item, idx) => (
                  <div key={idx} className="p-2 bg-gray-50 border border-gray-200 rounded-xl flex gap-2 items-center">
                    <input className="flex-1 bg-white border border-gray-200 rounded-lg px-3 py-2 focus:ring-2 focus:ring-black outline-none font-semibold text-sm" placeholder="Item Name (e.g. Dinner)" 
                      value={item.description} onChange={e => { const arr = [...pendingCharges]; arr[idx].description = e.target.value; setPendingCharges(arr); }} />
                    <div className="relative w-28">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 font-bold">₹</span>
                      <input type="number" min="0" className="w-full pl-7 pr-3 py-2 bg-white border border-gray-200 rounded-lg focus:ring-2 focus:ring-black outline-none font-semibold text-sm text-right" placeholder="Price"
                        value={item.rate} onChange={e => { const arr = [...pendingCharges]; arr[idx].rate = e.target.value; setPendingCharges(arr); }} />
                    </div>
                    <button type="button" onClick={() => setPendingCharges(pendingCharges.filter((_, i) => i !== idx))} className="p-2 text-red-500 bg-red-50 hover:bg-red-100 rounded-lg"><X size={16}/></button>
                  </div>
                ))}
                
                {pendingCharges.length === 0 && (
                  <div className="text-xs text-gray-400 font-medium italic py-4 text-center border-2 border-dashed border-gray-200 rounded-xl">Tap Add Item to add a charge.</div>
                )}
              </div>

              {pendingCharges.length > 0 && (
                <div className="pt-2">
                  <p className="text-sm font-black text-gray-900 text-right">
                    Total: ₹{pendingCharges.reduce((sum, item) => sum + (Number(item.rate) || 0), 0)}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* ---------------- PAYMENT ---------------- */}
          {tab === 'pay' && (
            <form id="manage-stay-pay-form" onSubmit={addPayment} className="space-y-4">
              <div className="p-3 bg-gray-50 rounded-xl flex justify-between text-sm font-bold">
                <span className="text-gray-500">Balance Due</span><span className="text-red-600">₹{Math.max(0, balance)}</span>
              </div>
              <div><label className={labelCls}>Amount Received (₹)</label>
                <div className="flex gap-2">
                  <input required type="number" min="1" max={balance} className={inputCls} value={payForm.amount}
                    onChange={e => setPayForm({ ...payForm, amount: e.target.value })} />
                  <button type="button" onClick={() => setPayForm({ ...payForm, amount: balance })}
                    className="px-4 bg-gray-100 rounded-xl text-xs font-bold whitespace-nowrap hover:bg-gray-200">Full</button>
                </div></div>
              <PaymentMethodSelector
                paymentMethod={payForm.paymentMethod}
                onChangeMethod={(m) => setPayForm((p) => ({ ...p, paymentMethod: m }))}
                totalAmount={Number(payForm.amount) || 0}
                splitBreakdown={payForm.splitBreakdown}
                onChangeSplit={(s) => setPayForm((p) => ({ ...p, splitBreakdown: s }))}
                allowWallet={Number(stay.guest?.ledgerBalance) > 0}
                walletBalance={Number(stay.guest?.ledgerBalance) || 0}
                allowKhata={true}
                theme="light"
                qrDetails={{
                  roomNumber: stay.room?.roomNumber,
                  guestName: stay.guest?.fullName,
                  hostel: stay.hostel
                }}
              />
              <div><label className={labelCls}>Note (optional)</label>
                <input className={inputCls} value={payForm.notes} onChange={e => setPayForm({ ...payForm, notes: e.target.value })} /></div>
            </form>
          )}

          {/* ---------------- CHANGE ROOM ---------------- */}
          {tab === 'room' && (
            <form id="manage-stay-shift-form" onSubmit={shiftRoom} className="space-y-4">
              <div className="p-3 bg-gray-50 rounded-xl text-sm font-bold">
                Current room: <span className="text-indigo-600">{stay.room?.roomNumber}</span>
              </div>
              <div><label className={labelCls}>Move to (only vacant rooms)</label>
                <select required className={inputCls} value={shiftForm.newRoomId} onChange={e => setShiftForm({ ...shiftForm, newRoomId: e.target.value })}>
                  <option value="">Select a room</option>
                  {freeRooms.map(r => <option key={r._id} value={r._id}>Room {r.roomNumber} — ₹{r.price24h}/day</option>)}
                </select>
                {rooms.length > 0 && freeRooms.length === 0 && <p className="text-xs text-red-500 mt-1 font-semibold">No vacant rooms available right now.</p>}
              </div>
              <div><label className={labelCls}>Price difference (₹) — use minus to reduce</label>
                <input type="number" className={inputCls} placeholder="0" value={shiftForm.priceAdjustment}
                  onChange={e => setShiftForm({ ...shiftForm, priceAdjustment: e.target.value })} /></div>
              <div><label className={labelCls}>Reason</label>
                <input className={inputCls} placeholder="AC not working, wants bigger room..." value={shiftForm.reason}
                  onChange={e => setShiftForm({ ...shiftForm, reason: e.target.value })} /></div>
              <p className="text-[11px] text-gray-400 font-semibold">Old room becomes vacant automatically. The change is saved in the stay history.</p>
            </form>
          )}

          {/* ---------------- EXTEND ---------------- */}
          {tab === 'extend' && (
            <form id="manage-stay-extend-form" onSubmit={extend} className="space-y-4">
              <div className="p-3 bg-gray-50 rounded-xl text-sm font-bold flex justify-between items-center">
                <span className="text-gray-500">Current checkout:</span>
                <span className="text-gray-900">{format(new Date(stay.expectedCheckOutDate), 'dd MMM, hh:mm a')}</span>
              </div>
              
              <div className="grid grid-cols-2 gap-3">
                <div><label className={labelCls}>Extend by Days</label>
                  <input type="number" min="0" className={inputCls} value={extendForm.extendDays}
                    onChange={e => setExtendForm({ ...extendForm, extendDays: e.target.value })} /></div>
                <div><label className={labelCls}>Extend by Hours</label>
                  <input type="number" min="0" max="23" className={inputCls} value={extendForm.extendHours}
                    onChange={e => setExtendForm({ ...extendForm, extendHours: e.target.value })} /></div>
              </div>

              <div className="p-3 bg-blue-50 border border-blue-100 rounded-xl text-sm font-bold flex justify-between items-center text-blue-900">
                <span>New checkout:</span>
                <span>{format(addHours(addDays(new Date(stay.expectedCheckOutDate), Number(extendForm.extendDays) || 0), Number(extendForm.extendHours) || 0), 'dd MMM, hh:mm a')}</span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div><label className={labelCls}>Extra rent (₹)</label>
                  <input type="number" min="0" className={inputCls} placeholder="0" value={extendForm.additionalRent}
                    onChange={e => setExtendForm({ ...extendForm, additionalRent: e.target.value })} /></div>
                <div><label className={labelCls}>Paid now (₹)</label>
                  <input type="number" min="0" className={inputCls} placeholder="0" value={extendForm.extensionPayment}
                    onChange={e => setExtendForm({ ...extendForm, extensionPayment: e.target.value })} /></div>
              </div>

              {Number(extendForm.extensionPayment) > 0 && (
                <div className="pt-1">
                  <label className={labelCls}>Payment Mode</label>
                  <PaymentMethodSelector
                    paymentMethod={extendForm.paymentMethod}
                    onChangeMethod={(m) => setExtendForm((p) => ({ ...p, paymentMethod: m }))}
                    totalAmount={Number(extendForm.extensionPayment) || 0}
                    splitBreakdown={extendForm.splitBreakdown}
                    onChangeSplit={(s) => setExtendForm((p) => ({ ...p, splitBreakdown: s }))}
                    theme="light"
                    qrDetails={{
                      roomNumber: stay.room?.roomNumber,
                      guestName: stay.guest?.fullName,
                      hostel: stay.hostel
                    }}
                  />
                </div>
              )}
            </form>
          )}

          {/* ---------------- EDIT DETAILS ---------------- */}
          {tab === 'edit' && (
            <form id="manage-stay-edit-form" onSubmit={handleSaveEdit} className="space-y-4">
              <div className="bg-amber-50/80 border border-amber-200 rounded-xl p-3 text-xs text-amber-950 font-bold flex items-center gap-2">
                <Edit3 size={16} className="text-amber-700 shrink-0" />
                <span>Galti se galat naam, phone, Aadhaar, timing ya amount enter ho gaya ho to yahan theek karein:</span>
              </div>

              {/* 1. GUEST DETAILS */}
              <div className="bg-gray-50/80 p-3.5 rounded-2xl border border-gray-200 space-y-3">
                <h4 className="text-xs font-black uppercase tracking-wider text-gray-700">1. Guest Information</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className={labelCls}>Guest Full Name *</label>
                    <input 
                      required 
                      className={inputCls} 
                      value={editForm.fullName} 
                      onChange={e => setEditForm({ ...editForm, fullName: e.target.value })} 
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Mobile Number</label>
                    <input 
                      type="tel"
                      className={inputCls} 
                      value={editForm.mobileNumber} 
                      onChange={e => setEditForm({ ...editForm, mobileNumber: e.target.value })} 
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className={labelCls}>ID Proof Type</label>
                    <select 
                      className={inputCls} 
                      value={editForm.idProofType} 
                      onChange={e => setEditForm({ ...editForm, idProofType: e.target.value })}
                    >
                      {['Aadhaar', 'Passport', 'Driving License', 'Voter ID', 'Other'].map(t => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>ID Proof / Aadhaar Number</label>
                    <input 
                      className={inputCls} 
                      placeholder="e.g. 1234 5678 9012"
                      value={editForm.idProofNumber} 
                      onChange={e => setEditForm({ ...editForm, idProofNumber: e.target.value })} 
                    />
                  </div>
                </div>

                <div>
                  <label className={labelCls}>Address</label>
                  <input 
                    className={inputCls} 
                    placeholder="Residential address"
                    value={editForm.address} 
                    onChange={e => setEditForm({ ...editForm, address: e.target.value })} 
                  />
                </div>

                {/* ID Images Upload / Preview */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  {/* Front Image */}
                  <div>
                    <label className={labelCls}>ID Front Photo</label>
                    <div className="flex items-center gap-2 mt-1">
                      {editForm.idProofImage ? (
                        <div className="relative group shrink-0">
                          <img src={getFullImageUrl(editForm.idProofImage)} alt="ID Front" className="w-14 h-10 object-cover rounded-lg border border-gray-300 shadow-xs" />
                          <div className="absolute inset-0 bg-black/50 rounded-lg flex items-center justify-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                            <a href={getFullImageUrl(editForm.idProofImage)} target="_blank" rel="noreferrer" className="text-white hover:text-emerald-400 p-0.5" title="View Full Photo">
                              <Eye size={12} />
                            </a>
                            <button type="button" onClick={() => handleQuickRotate('front')} className="text-white hover:text-emerald-400 p-0.5 cursor-pointer" title="Rotate 90°">
                              <RotateCw size={12} />
                            </button>
                            <button type="button" onClick={() => setCropModalData({ isOpen: true, side: 'front', imageSrc: getFullImageUrl(editForm.idProofImage) })} className="text-white hover:text-emerald-400 p-0.5 cursor-pointer" title="Crop & CamScanner Clean">
                              <Crop size={12} />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="w-14 h-10 rounded-lg border-2 border-dashed border-gray-200 bg-gray-50 flex items-center justify-center shrink-0">
                          <ImageIcon size={16} className="text-gray-400" />
                        </div>
                      )}
                      <label className="flex-1 cursor-pointer">
                        <span className="block w-full text-center py-2 px-3 bg-white hover:bg-gray-100 border border-gray-300 rounded-xl text-xs font-bold text-gray-700 shadow-2xs transition-colors">
                          {uploadingFront ? 'Uploading...' : editForm.idProofImage ? 'Change Front' : '+ Upload Front'}
                        </span>
                        <input type="file" accept="image/*" className="hidden" onChange={e => handleUploadImage(e.target.files[0], 'front')} />
                      </label>
                      {editForm.idProofImage && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleQuickRotate('front', 270)}
                            className="p-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl border border-gray-200 cursor-pointer"
                            title="Rotate 90° Left"
                          >
                            <RotateCcw size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickRotate('front', 90)}
                            className="p-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl border border-gray-200 cursor-pointer"
                            title="Rotate 90° Right"
                          >
                            <RotateCw size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setCropModalData({ isOpen: true, side: 'front', imageSrc: getFullImageUrl(editForm.idProofImage) })}
                            className="p-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-xl border border-emerald-200 cursor-pointer"
                            title="Visual Crop & CamScanner Clean"
                          >
                            <Crop size={13} />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Back Image */}
                  <div>
                    <label className={labelCls}>ID Back Photo</label>
                    <div className="flex items-center gap-2 mt-1">
                      {editForm.idProofImageBack ? (
                        <div className="relative group shrink-0">
                          <img src={getFullImageUrl(editForm.idProofImageBack)} alt="ID Back" className="w-14 h-10 object-cover rounded-lg border border-gray-300 shadow-xs" />
                          <div className="absolute inset-0 bg-black/50 rounded-lg flex items-center justify-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                            <a href={getFullImageUrl(editForm.idProofImageBack)} target="_blank" rel="noreferrer" className="text-white hover:text-emerald-400 p-0.5" title="View Full Photo">
                              <Eye size={12} />
                            </a>
                            <button type="button" onClick={() => handleQuickRotate('back', 90)} className="text-white hover:text-emerald-400 p-0.5 cursor-pointer" title="Rotate 90°">
                              <RotateCw size={12} />
                            </button>
                            <button type="button" onClick={() => setCropModalData({ isOpen: true, side: 'back', imageSrc: getFullImageUrl(editForm.idProofImageBack) })} className="text-white hover:text-emerald-400 p-0.5 cursor-pointer" title="Crop & CamScanner Clean">
                              <Crop size={12} />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="w-14 h-10 rounded-lg border-2 border-dashed border-gray-200 bg-gray-50 flex items-center justify-center shrink-0">
                          <ImageIcon size={16} className="text-gray-400" />
                        </div>
                      )}
                      <label className="flex-1 cursor-pointer">
                        <span className="block w-full text-center py-2 px-3 bg-white hover:bg-gray-100 border border-gray-300 rounded-xl text-xs font-bold text-gray-700 shadow-2xs transition-colors">
                          {uploadingBack ? 'Uploading...' : editForm.idProofImageBack ? 'Change Back' : '+ Upload Back'}
                        </span>
                        <input type="file" accept="image/*" className="hidden" onChange={e => handleUploadImage(e.target.files[0], 'back')} />
                      </label>
                      {editForm.idProofImageBack && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleQuickRotate('back', 270)}
                            className="p-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl border border-gray-200 cursor-pointer"
                            title="Rotate 90° Left"
                          >
                            <RotateCcw size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickRotate('back', 90)}
                            className="p-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl border border-gray-200 cursor-pointer"
                            title="Rotate 90° Right"
                          >
                            <RotateCw size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setCropModalData({ isOpen: true, side: 'back', imageSrc: getFullImageUrl(editForm.idProofImageBack) })}
                            className="p-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-xl border border-emerald-200 cursor-pointer"
                            title="Visual Crop & CamScanner Clean"
                          >
                            <Crop size={13} />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* 2. TIMINGS & RENT */}
              <div className="bg-gray-50/80 p-3.5 rounded-2xl border border-gray-200 space-y-3">
                <h4 className="text-xs font-black uppercase tracking-wider text-gray-700">2. Stay Dates & Rent</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className={labelCls}>Check-In Date & Time</label>
                    <input 
                      type="datetime-local" 
                      className={inputCls} 
                      value={editForm.checkInDate} 
                      onChange={e => setEditForm({ ...editForm, checkInDate: e.target.value })} 
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Expected Check-Out Date & Time</label>
                    <input 
                      type="datetime-local" 
                      className={inputCls} 
                      value={editForm.expectedCheckOutDate} 
                      onChange={e => setEditForm({ ...editForm, expectedCheckOutDate: e.target.value })} 
                    />
                  </div>
                </div>

                {stay.status === 'Checked Out' && (
                  <div>
                    <label className={labelCls}>Actual Check-Out Date & Time</label>
                    <input 
                      type="datetime-local" 
                      className={inputCls} 
                      value={editForm.actualCheckOutDate} 
                      onChange={e => setEditForm({ ...editForm, actualCheckOutDate: e.target.value })} 
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className={labelCls}>Total Agreed Rent (₹)</label>
                    <input 
                      type="number" 
                      min="0" 
                      className={inputCls} 
                      value={editForm.totalAmount} 
                      onChange={e => setEditForm({ ...editForm, totalAmount: e.target.value })} 
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Occupants / Guests</label>
                    <input 
                      type="number" 
                      min="1" 
                      className={inputCls} 
                      value={editForm.occupants} 
                      onChange={e => setEditForm({ ...editForm, occupants: e.target.value })} 
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className={labelCls}>Broker / Auto Name (Opt)</label>
                    <input 
                      className={inputCls} 
                      placeholder="e.g. Raju Auto" 
                      value={editForm.commissionTo} 
                      onChange={e => setEditForm({ ...editForm, commissionTo: e.target.value })} 
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[10px] font-black uppercase tracking-wider text-gray-500">Broker Mobile</label>
                      {editForm.commissionPhone && (
                        <div className="flex items-center gap-1.5">
                          <a
                            href={`tel:${editForm.commissionPhone.replace(/\D/g, '')}`}
                            className="text-emerald-600 hover:text-emerald-700 text-[10px] font-black flex items-center gap-0.5"
                            title="Call Broker"
                          >
                            <Phone size={10} /> Call
                          </a>
                          <a
                            href={`https://wa.me/91${editForm.commissionPhone.replace(/\D/g, '').slice(-10)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-green-600 hover:text-green-700 text-[10px] font-black flex items-center gap-0.5"
                            title="WhatsApp Broker"
                          >
                            <MessageSquare size={10} /> WA
                          </a>
                        </div>
                      )}
                    </div>
                    <input 
                      type="tel"
                      maxLength={13}
                      className={inputCls} 
                      placeholder="e.g. 9876543210" 
                      value={editForm.commissionPhone} 
                      onChange={e => setEditForm({ ...editForm, commissionPhone: e.target.value })} 
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Broker Amount (₹)</label>
                    <input 
                      type="number" 
                      min="0" 
                      className={inputCls} 
                      placeholder="0" 
                      value={editForm.commissionAmount} 
                      onChange={e => setEditForm({ ...editForm, commissionAmount: e.target.value })} 
                    />
                  </div>
                </div>
              </div>

              {/* 3. PAYMENTS & PAYMENT MODE */}
              <div className="bg-gray-50/80 p-3.5 rounded-2xl border border-gray-200 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-black uppercase tracking-wider text-gray-700">
                    3. Payment Amount & Mode (Cash / UPI / Card)
                  </h4>
                  <span className="text-xs font-bold text-gray-600">
                    Total Paid: <span className="text-green-600 font-black">₹{editPayments.reduce((s, p) => s + (Number(p.amount) || 0), 0) + (Number(newPaymentForm.amount) || 0)}</span>
                  </span>
                </div>

                {editPayments.length > 0 ? (
                  <div className="space-y-3">
                    {editPayments.map((p, idx) => (
                      <div key={p._id || idx} className="p-3 bg-white border border-gray-200 rounded-xl space-y-2.5 shadow-2xs">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-gray-600">
                            Payment #{idx + 1} {p.paymentDate ? `• ${format(new Date(p.paymentDate), 'dd MMM, hh:mm a')}` : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeletePayment(p._id, idx)}
                            className="text-red-500 hover:text-red-700 p-1 hover:bg-red-50 rounded-lg transition-colors flex items-center gap-1 text-[11px] font-bold"
                            title="Delete Payment"
                          >
                            <Trash2 size={13} /> Remove
                          </button>
                        </div>

                        <div>
                          <label className={labelCls}>Payment Mode</label>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 mt-1">
                            {['Cash', 'UPI', 'Card', 'Bank Transfer'].map(method => (
                              <button
                                type="button"
                                key={method}
                                onClick={() => {
                                  const arr = [...editPayments];
                                  arr[idx] = { ...arr[idx], paymentMethod: method };
                                  setEditPayments(arr);
                                }}
                                className={`py-2 text-xs font-black rounded-lg border transition-all ${
                                  p.paymentMethod === method
                                    ? method === 'Cash'
                                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                      : method === 'UPI'
                                      ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                                      : method === 'Card'
                                      ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                                      : 'bg-black text-white border-black shadow-xs'
                                    : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                                }`}
                              >
                                {method === 'Bank Transfer' ? 'Bank' : method}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className={labelCls}>Amount Paid (₹)</label>
                            <input
                              type="number"
                              min="0"
                              className={inputCls}
                              value={p.amount}
                              onChange={e => {
                                const arr = [...editPayments];
                                arr[idx] = { ...arr[idx], amount: e.target.value };
                                setEditPayments(arr);
                              }}
                            />
                          </div>
                          <div>
                            <label className={labelCls}>Note / Remarks (Optional)</label>
                            <input
                              className={inputCls}
                              placeholder="e.g. Advance paid"
                              value={p.notes || ''}
                              onChange={e => {
                                const arr = [...editPayments];
                                arr[idx] = { ...arr[idx], notes: e.target.value };
                                setEditPayments(arr);
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-3 bg-white border border-dashed border-gray-300 rounded-xl space-y-2.5">
                    <p className="text-xs font-bold text-gray-500">No advance payment recorded yet.</p>
                    
                    <div>
                      <label className={labelCls}>Paid Amount (₹)</label>
                      <input
                        type="number"
                        min="0"
                        placeholder="0"
                        className={inputCls}
                        value={newPaymentForm.amount}
                        onChange={e => setNewPaymentForm({ ...newPaymentForm, amount: e.target.value })}
                      />
                    </div>

                    <div>
                      <label className={labelCls}>Select Payment Mode</label>
                      <PaymentMethodSelector
                        paymentMethod={newPaymentForm.paymentMethod}
                        onChangeMethod={(m) => setNewPaymentForm((p) => ({ ...p, paymentMethod: m }))}
                        totalAmount={Number(newPaymentForm.amount) || 0}
                        splitBreakdown={newPaymentForm.splitBreakdown}
                        onChangeSplit={(s) => setNewPaymentForm((p) => ({ ...p, splitBreakdown: s }))}
                        theme="light"
                        allowBankTransfer={true}
                        qrDetails={{
                          roomNumber: stay.room?.roomNumber,
                          guestName: stay.guest?.fullName,
                          hostel: stay.hostel
                        }}
                      />
                    </div>
                  </div>
                )}

                {/* Add Additional Payment Entry */}
                {editPayments.length > 0 && (
                  <div>
                    {!showAddPaymentRow ? (
                      <button
                        type="button"
                        onClick={() => setShowAddPaymentRow(true)}
                        className="text-xs font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1.5 px-2 py-1 rounded-lg hover:bg-indigo-50 transition-colors"
                      >
                        <Plus size={14} /> + Add Another Payment Entry
                      </button>
                    ) : (
                      <div className="p-3 bg-indigo-50/50 border border-indigo-200 rounded-xl space-y-2.5">
                        <div className="flex justify-between items-center">
                          <span className="text-xs font-black text-indigo-950">+ New Payment Entry</span>
                          <button
                            type="button"
                            onClick={() => {
                              setShowAddPaymentRow(false);
                              setNewPaymentForm({ amount: '', paymentMethod: 'Cash', notes: '' });
                            }}
                            className="text-gray-400 hover:text-gray-600"
                          >
                            <X size={14} />
                          </button>
                        </div>

                        <div>
                          <label className={labelCls}>Amount (₹)</label>
                          <input
                            type="number"
                            min="1"
                            placeholder="Amount (₹)"
                            className={inputCls}
                            value={newPaymentForm.amount}
                            onChange={e => setNewPaymentForm({ ...newPaymentForm, amount: e.target.value })}
                          />
                        </div>

                        <div>
                          <label className={labelCls}>Payment Mode</label>
                          <PaymentMethodSelector
                            paymentMethod={newPaymentForm.paymentMethod}
                            onChangeMethod={(m) => setNewPaymentForm((p) => ({ ...p, paymentMethod: m }))}
                            totalAmount={Number(newPaymentForm.amount) || 0}
                            splitBreakdown={newPaymentForm.splitBreakdown}
                            onChangeSplit={(s) => setNewPaymentForm((p) => ({ ...p, splitBreakdown: s }))}
                            theme="light"
                            allowBankTransfer={true}
                            qrDetails={{
                              roomNumber: stay.room?.roomNumber,
                              guestName: stay.guest?.fullName,
                              hostel: stay.hostel
                            }}
                          />
                        </div>

                        <div>
                          <label className={labelCls}>Note</label>
                          <input
                            placeholder="Note (optional)"
                            className={inputCls}
                            value={newPaymentForm.notes}
                            onChange={e => setNewPaymentForm({ ...newPaymentForm, notes: e.target.value })}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

            </form>
          )}
        </div>

        {/* Footer actions - Contextual per Active Tab */}
        <div className="px-4 sm:px-6 py-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] sm:py-4 bg-gray-50 border-t border-gray-100 flex flex-wrap sm:flex-nowrap gap-2 sm:gap-3 shrink-0 items-center justify-between">
          {tab === 'bill' && (
            <>
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
                {stay.groupId && (
                  <button 
                    type="button" 
                    onClick={() => setIsMergedModalOpen(true)}
                    className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 sm:gap-2 px-3.5 sm:px-4 py-2 sm:py-2.5 bg-purple-700 text-white rounded-xl text-xs sm:text-sm font-bold hover:bg-purple-800 active:scale-95 transition-all shadow-sm cursor-pointer"
                    title="View & Print Consolidated Master Group Bill"
                  >
                    <Building2 size={15} /> Master Group Bill
                  </button>
                )}
                <button 
                  type="button"
                  onClick={() => setIsInvoiceModalOpen(true)}
                  className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 sm:gap-2 px-3.5 sm:px-4 py-2 sm:py-2.5 bg-black text-white rounded-xl text-xs sm:text-sm font-bold hover:bg-gray-800 active:scale-95 transition-all shadow-sm"
                >
                  <Eye size={15} /> {stay.groupId ? 'Room Bill' : 'View & Print Bill'}
                </button>
                <button 
                  type="button"
                  onClick={() => setShowGrcModal(true)}
                  className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 py-2 sm:py-2.5 bg-indigo-50 border border-indigo-200 text-indigo-700 hover:bg-indigo-100 rounded-xl text-xs sm:text-sm font-black active:scale-95 transition-all shadow-2xs"
                  title="Print Guest Registration Card (GRC)"
                >
                  <FileText size={15} /> GRC
                </button>
                <button 
                  type="button"
                  onClick={() => printInvoice(stay, payments)}
                  className="hidden md:flex items-center justify-center gap-1.5 sm:gap-2 px-3.5 py-2 sm:py-2.5 bg-white border border-gray-200 rounded-xl text-xs sm:text-sm font-bold text-gray-700 hover:bg-gray-100 active:scale-95 transition-all shadow-xs"
                >
                  <Printer size={15} /> Quick Print
                </button>
              </div>
              {isOpen && (
                <div className="flex items-center gap-2 w-full sm:w-auto sm:ml-auto">
                  {stay.groupId && (
                    <button
                      type="button"
                      onClick={() => setIsGroupCheckoutOpen(true)}
                      className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 py-2 sm:py-2.5 px-4 bg-purple-700 hover:bg-purple-800 text-white rounded-xl text-xs sm:text-sm font-black uppercase tracking-wide active:scale-95 shadow-md transition-all cursor-pointer"
                    >
                      <Building2 size={15} /> Group Checkout ({stay.groupTotalRooms || 'All'} Rooms)
                    </button>
                  )}
                  <button 
                    type="button"
                    onClick={() => onCheckout(stay)}
                    className="flex-1 sm:flex-initial sm:min-w-44 flex items-center justify-center gap-1.5 sm:gap-2 py-2 sm:py-2.5 px-5 bg-red-600 text-white rounded-xl text-xs sm:text-sm font-black uppercase tracking-wide hover:bg-red-700 active:scale-95 shadow-md transition-all cursor-pointer"
                  >
                    <LogOut size={15} /> {stay.groupId ? `Checkout Only Room ${stay.room?.roomNumber}` : 'Checkout Guest'}
                  </button>
                </div>
              )}
            </>
          )}

          {tab === 'charge' && (
            <>
              <button
                type="button"
                onClick={() => setTab('bill')}
                className="px-4 py-2.5 bg-white border border-gray-300 rounded-xl text-xs font-bold text-gray-700 hover:bg-gray-100 active:scale-95 transition-all"
              >
                Back to Bill
              </button>
              <button
                type="button"
                disabled={busy || pendingCharges.length === 0}
                onClick={submitPendingCharges}
                className="flex-1 sm:flex-initial sm:min-w-48 py-2.5 sm:py-3 px-6 bg-black text-white rounded-xl text-xs sm:text-sm font-black uppercase tracking-wide hover:bg-gray-800 active:scale-95 shadow-md transition-all disabled:opacity-50 flex items-center justify-center gap-2 ml-auto"
              >
                {busy ? 'Adding...' : `Add ₹${pendingCharges.reduce((s, it) => s + (Number(it.rate) || 0), 0)} to Bill ✓`}
              </button>
            </>
          )}

          {tab === 'pay' && (
            <>
              <button
                type="button"
                onClick={() => setTab('bill')}
                className="px-4 py-2.5 bg-white border border-gray-300 rounded-xl text-xs font-bold text-gray-700 hover:bg-gray-100 active:scale-95 transition-all"
              >
                Back to Bill
              </button>
              <button
                type="submit"
                form="manage-stay-pay-form"
                disabled={busy || balance <= 0 || !payForm.amount}
                className="flex-1 sm:flex-initial sm:min-w-48 py-2.5 sm:py-3 px-6 bg-emerald-600 text-white rounded-xl text-xs sm:text-sm font-black uppercase tracking-wide hover:bg-emerald-700 active:scale-95 shadow-md transition-all disabled:opacity-50 flex items-center justify-center gap-2 ml-auto"
              >
                {busy ? 'Recording...' : balance <= 0 ? 'Nothing Due' : `Record Payment (₹${payForm.amount || 0}) ✓`}
              </button>
            </>
          )}

          {tab === 'room' && (
            <>
              <button
                type="button"
                onClick={() => setTab('bill')}
                className="px-4 py-2.5 bg-white border border-gray-300 rounded-xl text-xs font-bold text-gray-700 hover:bg-gray-100 active:scale-95 transition-all"
              >
                Back to Bill
              </button>
              <button
                type="submit"
                form="manage-stay-shift-form"
                disabled={busy || !shiftForm.newRoomId}
                className="flex-1 sm:flex-initial sm:min-w-48 py-2.5 sm:py-3 px-6 bg-indigo-600 text-white rounded-xl text-xs sm:text-sm font-black uppercase tracking-wide hover:bg-indigo-700 active:scale-95 shadow-md transition-all disabled:opacity-50 flex items-center justify-center gap-2 ml-auto"
              >
                {busy ? 'Moving Room...' : 'Confirm Room Change ✓'}
              </button>
            </>
          )}

          {tab === 'extend' && (
            <>
              <button
                type="button"
                onClick={() => setTab('bill')}
                className="px-4 py-2.5 bg-white border border-gray-300 rounded-xl text-xs font-bold text-gray-700 hover:bg-gray-100 active:scale-95 transition-all"
              >
                Back to Bill
              </button>
              <button
                type="submit"
                form="manage-stay-extend-form"
                disabled={busy}
                className="flex-1 sm:flex-initial sm:min-w-48 py-2.5 sm:py-3 px-6 bg-blue-600 text-white rounded-xl text-xs sm:text-sm font-black uppercase tracking-wide hover:bg-blue-700 active:scale-95 shadow-md transition-all disabled:opacity-50 flex items-center justify-center gap-2 ml-auto"
              >
                {busy ? 'Extending...' : 'Confirm Extend Stay ✓'}
              </button>
            </>
          )}

          {tab === 'edit' && (
            <>
              <button
                type="button"
                onClick={() => setTab('bill')}
                className="px-4 py-2.5 bg-white border border-gray-300 rounded-xl text-xs font-bold text-gray-700 hover:bg-gray-100 active:scale-95 transition-all"
              >
                Back to Bill
              </button>
              <button
                type="submit"
                form="manage-stay-edit-form"
                disabled={busy}
                className="flex-1 sm:flex-initial sm:min-w-52 py-2.5 sm:py-3 px-6 bg-black text-white rounded-xl text-xs sm:text-sm font-black uppercase tracking-wide hover:bg-gray-800 active:scale-95 shadow-md transition-all disabled:opacity-50 flex items-center justify-center gap-2 ml-auto"
              >
                {busy ? 'Saving Changes...' : 'Save & Update Details ✓'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
    {isInvoiceModalOpen && (
      <InvoiceModal 
        stay={stay} 
        payments={payments} 
        onClose={() => {
          setIsInvoiceModalOpen(false);
          reload();
          if (onChanged) onChanged();
        }} 
      />
    )}
    {isMergedModalOpen && (
      <MergedCorporateInvoiceModal
        initialStays={[stay]}
        allStays={activeStaysList.length > 0 ? activeStaysList : [stay]}
        onClose={() => {
          setIsMergedModalOpen(false);
          reload();
          if (onChanged) onChanged();
        }}
        onStayUpdated={() => {
          reload();
          if (onChanged) onChanged();
        }}
      />
    )}
    {isGroupCheckoutOpen && stay.groupId && (
      <GroupCheckoutModal
        isOpen={isGroupCheckoutOpen}
        groupId={stay.groupId}
        onClose={() => setIsGroupCheckoutOpen(false)}
        onSuccess={() => {
          reload();
          fetchGroupSummary(stay.groupId);
          if (onChanged) onChanged();
        }}
      />
    )}
    {groupManageTab && stay.groupId && (
      <Suspense fallback={null}>
        <GroupManageModal
          isOpen={Boolean(groupManageTab)}
          groupId={stay.groupId}
          initialTab={groupManageTab}
          onClose={() => setGroupManageTab(null)}
          onChanged={() => {
            reload();
            fetchGroupSummary(stay.groupId);
            if (onChanged) onChanged();
          }}
          onOpenMasterBill={() => {
            setGroupManageTab(null);
            setIsMergedModalOpen(true);
          }}
          onOpenGroupCheckout={() => {
            setGroupManageTab(null);
            setIsGroupCheckoutOpen(true);
          }}
          onManageSingleStay={(subStay) => {
            setGroupManageTab(null);
            if (subStay && subStay._id) {
              setStay(subStay);
              setTab('bill');
              axios.get(`${API}/api/stays/${subStay._id}`).then((res) => {
                const fresh = res.data?.data?.stay || res.data?.data;
                if (fresh) setStay(fresh);
                if (res.data?.data?.payments) setPayments(res.data.data.payments);
              }).catch(() => {});
            }
          }}
        />
      </Suspense>
    )}
    {showGrcModal && (
      <GuestRegistrationCardModal
        isOpen={showGrcModal}
        onClose={() => setShowGrcModal(false)}
        stayData={stay}
        roomData={stay.room}
        groupStays={groupStaysList}
        guests={stay.guest ? [stay.guest, ...(stay.coGuests || [])] : []}
        hotelData={stay.hostel}
      />
    )}
    {/* Guest ID Proof Quick Preview Lightbox */}
    {showIdProofModal && (
      <div 
        className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[10000] flex items-center justify-center p-3 sm:p-4"
        onClick={() => setShowIdProofModal(false)}
      >
        <div 
          className="bg-white rounded-3xl max-w-xl w-full p-5 sm:p-6 space-y-4 shadow-2xl animate-in zoom-in-95 duration-200 flex flex-col max-h-[90vh] overflow-y-auto"
          onClick={e => e.stopPropagation()}
        >
          <div className="flex justify-between items-center border-b border-gray-100 pb-3 shrink-0">
            <div>
              <h3 className="font-black text-gray-900 text-base">{stay.guest?.fullName} — ID Proof</h3>
              <p className="text-xs text-gray-500 font-bold">{stay.guest?.idProofType}: <span className="font-mono text-gray-800">{stay.guest?.idProofNumber || 'N/A'}</span></p>
            </div>
            <button 
              type="button" 
              onClick={() => setShowIdProofModal(false)}
              className="p-1.5 text-gray-400 hover:text-black hover:bg-gray-100 rounded-full cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>

          <div className="space-y-4 flex-1">
            {stay.guest?.isAadhaarVerified && (
              <div className="p-3 bg-emerald-50 rounded-2xl border border-emerald-200 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CheckCircle2 size={18} className="text-emerald-600" />
                  <div>
                    <p className="text-xs font-black text-emerald-950 uppercase tracking-wide">
                      Aadhaar QR Verified
                    </p>
                    <p className="text-[10px] text-emerald-800 font-medium">
                      Identity details successfully scanned & matched with digital QR.
                    </p>
                  </div>
                </div>
                <span className="text-[10px] font-mono font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded">
                  VERIFIED
                </span>
              </div>
            )}
            {stay.guest?.idProofImage ? (
              <div>
                <p className="text-[10px] font-black uppercase tracking-wider text-gray-400 mb-1">Front Side</p>
                <img 
                  src={getFullImageUrl(stay.guest.idProofImage)} 
                  alt="ID Proof Front" 
                  className="w-full max-h-64 object-contain rounded-2xl border border-gray-200 bg-gray-50 shadow-2xs"
                />
              </div>
            ) : null}
            {stay.guest?.idProofImageBack ? (
              <div>
                <p className="text-[10px] font-black uppercase tracking-wider text-gray-400 mb-1">Back Side</p>
                <img 
                  src={getFullImageUrl(stay.guest.idProofImageBack)} 
                  alt="ID Proof Back" 
                  className="w-full max-h-64 object-contain rounded-2xl border border-gray-200 bg-gray-50 shadow-2xs"
                />
              </div>
            ) : null}
          </div>

          <div className="flex justify-end pt-3 border-t border-gray-100 shrink-0">
            <button 
              type="button" 
              onClick={() => setShowIdProofModal(false)}
              className="px-5 py-2.5 bg-black hover:bg-gray-800 text-white text-xs font-black uppercase tracking-wider rounded-xl transition-all active:scale-95 cursor-pointer shadow-sm"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    )}

    {/* 2-Option Delete Stay Confirmation Modal (Decoupled Portal) */}
    {showDeleteModal && createPortal(
      <div 
        className="fixed inset-0 z-[100000] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in"
        onClick={(e) => {
          e.stopPropagation();
          setShowDeleteModal(false);
        }}
      >
        <div 
          className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-5 animate-in zoom-in-95 text-left"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0 shadow-xs">
                <Trash2 size={22} />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900 leading-tight">
                  {isHindi ? 'बुकिंग प्रविष्टि हटाएं' : 'Delete Stay Entry'}
                </h3>
                <p className="text-xs text-slate-500 font-semibold mt-0.5">
                  {isHindi ? 'कमरा' : 'Room'} {stay.room?.roomNumber || 'Room'} • {stay.guest?.fullName || (isHindi ? 'अतिथि' : 'Guest')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowDeleteModal(false);
              }}
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-full hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>

          <div className="space-y-3">
            <p className="text-xs text-slate-600 font-medium">
              {isHindi 
                ? 'कृपया चुनें कि आप इस प्रविष्टि को कैसे हटाना चाहते हैं:' 
                : 'Please select how you want to remove this entry:'}
            </p>

            {/* Option 1: Soft / History-only Delete */}
            <div
              onClick={(e) => {
                e.stopPropagation();
                setDeleteMode('history_only');
              }}
              className={`p-4 rounded-2xl border-2 transition-all cursor-pointer ${
                deleteMode === 'history_only'
                  ? 'border-amber-500 bg-amber-50/60 shadow-xs'
                  : 'border-slate-200 hover:border-slate-300 bg-white'
              }`}
            >
              <div className="flex items-start gap-3">
                <input
                  type="radio"
                  name="deleteMode"
                  checked={deleteMode === 'history_only'}
                  onChange={() => setDeleteMode('history_only')}
                  onClick={(e) => e.stopPropagation()}
                  className="mt-1 h-4 w-4 text-amber-600 border-slate-300 focus:ring-amber-500 cursor-pointer"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black text-slate-900">
                      {isHindi 
                        ? '१. केवल सक्रिय सूची से हटाएं (वित्तीय रिकॉर्ड सुरक्षित)' 
                        : '1. Remove from Active Stays Only (Preserve Financials)'}
                    </span>
                    <span className="text-[10px] font-bold text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full shrink-0">
                      {isHindi ? 'केवल इतिहास' : 'History Only'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 font-medium mt-1">
                    {isHindi
                      ? 'कमरा तुरंत खाली हो जाएगा। इस बुकिंग के भुगतान दैनिक रोकड़ बही और वित्तीय रिपोर्ट में सुरक्षित रहेंगे।'
                      : 'Room will be freed immediately and removed from active list. Received payments remain safe in daily cash drawer and financial reports.'}
                  </p>
                </div>
              </div>
            </div>

            {/* Option 2: Full Wipeout Delete */}
            <div
              onClick={(e) => {
                e.stopPropagation();
                setDeleteMode('full');
              }}
              className={`p-4 rounded-2xl border-2 transition-all cursor-pointer ${
                deleteMode === 'full'
                  ? 'border-rose-600 bg-rose-50/70 shadow-xs'
                  : 'border-slate-200 hover:border-slate-300 bg-white'
              }`}
            >
              <div className="flex items-start gap-3">
                <input
                  type="radio"
                  name="deleteMode"
                  checked={deleteMode === 'full'}
                  onChange={() => setDeleteMode('full')}
                  onClick={(e) => e.stopPropagation()}
                  className="mt-1 h-4 w-4 text-rose-600 border-slate-300 focus:ring-rose-500 cursor-pointer"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black text-rose-950">
                      {isHindi 
                        ? '२. संपूर्ण डेटा हटाएं (वित्तीय रिकॉर्ड सहित मिटाएं)' 
                        : '2. Complete Wipeout (Delete Stay & Financial Records)'}
                    </span>
                    <span className="text-[10px] font-bold text-rose-700 bg-rose-100 px-2 py-0.5 rounded-full shrink-0">
                      {isHindi ? 'पूर्ण विलोपन' : 'Full Delete'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 font-medium mt-1">
                    {isHindi
                      ? 'बुकिंग और उससे जुड़े सभी भुगतान, बिलिंग और लेजर रिकॉर्ड पूरी तरह मिटा दिए जाएंगे। गलत प्रविष्टि ठीक करने के लिए उपयुक्त।'
                      : 'The stay, associated payments, billing, and ledger balances will be completely deleted. Best for correcting mistaken entries.'}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowDeleteModal(false);
              }}
              disabled={isDeleting}
              className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-xl transition-all cursor-pointer"
            >
              {isHindi ? 'रद्द करें' : 'Cancel'}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleDeleteStay();
              }}
              disabled={isDeleting}
              className={`px-5 py-2 text-xs font-black uppercase tracking-wider text-white rounded-xl transition-all shadow-md active:scale-95 cursor-pointer flex items-center gap-1.5 ${
                deleteMode === 'full' ? 'bg-rose-600 hover:bg-rose-700' : 'bg-amber-600 hover:bg-amber-700'
              }`}
            >
              {isDeleting ? (
                <span>{isHindi ? 'हटाया जा रहा है...' : 'Deleting...'}</span>
              ) : (
                <>
                  <Trash2 size={13} />
                  <span>{isHindi ? 'पुष्टि करें और हटाएं' : 'Confirm Delete'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>,
      document.body
    )}

    {/* 🚫 DEDICATED OFFICIAL CANCELLATION & REFUND MODAL */}
    {showRefundModal && createPortal(
      <div 
        className="fixed inset-0 z-[100000] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in"
        onClick={(e) => {
          e.stopPropagation();
          setShowRefundModal(false);
        }}
      >
        <div 
          className="bg-white rounded-3xl max-w-xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-in zoom-in-95 text-left max-h-[92vh] overflow-y-auto"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-start justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 shadow-xs">
                <RotateCcw size={22} />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900 leading-tight">
                  {isHindi ? 'बुकिंग निरस्तीकरण एवं रिफंड' : 'Cancel Booking & Process Refund'}
                </h3>
                <p className="text-xs text-slate-500 font-semibold mt-0.5">
                  {isHindi ? 'कमरा' : 'Room'} {stay.room?.roomNumber || 'Room'} • {stay.guest?.fullName || (isHindi ? 'अतिथि' : 'Guest')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowRefundModal(false);
              }}
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-full hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>

          {/* Guest Payment Snapshot */}
          <div className="grid grid-cols-2 gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs">
            <div>
              <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">
                {isHindi ? 'कुल कमरा किराया' : 'Total Stay Tariff'}
              </span>
              <span className="text-sm font-black text-slate-900 font-mono">₹{stay.totalAmount || 0}</span>
            </div>
            <div>
              <span className="text-[10px] font-black text-emerald-600 uppercase tracking-wider block">
                {isHindi ? 'अतिथि द्वारा कुल भुगतान' : 'Total Paid by Guest'}
              </span>
              <span className="text-sm font-black text-emerald-700 font-mono">₹{stay.paidAmount || 0}</span>
            </div>
          </div>

          {/* Quick Presets */}
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1.5">
              {isHindi ? 'त्वरित रिफंड विकल्प:' : 'Quick Refund Preset:'}
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  const paid = Math.max(0, Number(stay.paidAmount) || 0);
                  setRefundForm(f => ({ ...f, refundAmount: paid, cancellationCharge: 0 }));
                }}
                className={`px-3 py-1.5 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                  Number(refundForm.cancellationCharge) === 0 && Number(refundForm.refundAmount) === Number(stay.paidAmount || 0)
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                {isHindi ? `१००% पूर्ण रिफंड (₹${stay.paidAmount || 0})` : `100% Full Refund (₹${stay.paidAmount || 0})`}
              </button>
              {Number(stay.paidAmount || 0) >= 200 && (
                <button
                  type="button"
                  onClick={() => {
                    const paid = Math.max(0, Number(stay.paidAmount) || 0);
                    setRefundForm(f => ({ ...f, refundAmount: Math.max(0, paid - 200), cancellationCharge: 200 }));
                  }}
                  className={`px-3 py-1.5 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                    Number(refundForm.cancellationCharge) === 200
                      ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {isHindi ? `₹२०० शुल्क (रिफंड ₹${Math.max(0, (stay.paidAmount || 0) - 200)})` : `Keep ₹200 Fee (Refund ₹${Math.max(0, (stay.paidAmount || 0) - 200)})`}
                </button>
              )}
              {Number(stay.paidAmount || 0) >= 500 && (
                <button
                  type="button"
                  onClick={() => {
                    const paid = Math.max(0, Number(stay.paidAmount) || 0);
                    setRefundForm(f => ({ ...f, refundAmount: Math.max(0, paid - 500), cancellationCharge: 500 }));
                  }}
                  className={`px-3 py-1.5 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                    Number(refundForm.cancellationCharge) === 500
                      ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {isHindi ? `₹५०० शुल्क (रिफंड ₹${Math.max(0, (stay.paidAmount || 0) - 500)})` : `Keep ₹500 Fee (Refund ₹${Math.max(0, (stay.paidAmount || 0) - 500)})`}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const paid = Math.max(0, Number(stay.paidAmount) || 0);
                  setRefundForm(f => ({ ...f, refundAmount: 0, cancellationCharge: paid }));
                }}
                className={`px-3 py-1.5 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                  Number(refundForm.refundAmount) === 0 && Number(refundForm.cancellationCharge) === Number(stay.paidAmount || 0)
                    ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                {isHindi ? 'कोई रिफंड नहीं (०%)' : 'No Refund (0%)'}
              </button>
            </div>
          </div>

          {/* Refund & Cancellation Amounts */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-black text-emerald-800 uppercase tracking-wider mb-1">
                {isHindi ? 'अतिथि को रिफंड राशि (₹)' : 'Refund Amount to Guest (₹)'}
              </label>
              <input
                type="number"
                min="0"
                max={stay.paidAmount || 0}
                value={refundForm.refundAmount}
                onChange={(e) => {
                  const val = Math.max(0, Number(e.target.value) || 0);
                  const total = Math.max(0, Number(stay.paidAmount) || 0);
                  setRefundForm(f => ({
                    ...f,
                    refundAmount: val,
                    cancellationCharge: Math.max(0, Math.round((total - val) * 100) / 100)
                  }));
                }}
                className="w-full px-3.5 py-2 text-sm font-black font-mono text-emerald-900 bg-emerald-50/60 border border-emerald-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
              />
            </div>
            <div>
              <label className="block text-[11px] font-black text-amber-800 uppercase tracking-wider mb-1">
                {isHindi ? 'होटल का कैंसिलेशन शुल्क (₹)' : 'Hotel Cancellation Fee (₹)'}
              </label>
              <input
                type="number"
                min="0"
                max={stay.paidAmount || 0}
                value={refundForm.cancellationCharge}
                onChange={(e) => {
                  const val = Math.max(0, Number(e.target.value) || 0);
                  const total = Math.max(0, Number(stay.paidAmount) || 0);
                  setRefundForm(f => ({
                    ...f,
                    cancellationCharge: val,
                    refundAmount: Math.max(0, Math.round((total - val) * 100) / 100)
                  }));
                }}
                className="w-full px-3.5 py-2 text-sm font-black font-mono text-amber-900 bg-amber-50/60 border border-amber-300 rounded-xl focus:ring-2 focus:ring-amber-500 focus:outline-hidden"
              />
            </div>
          </div>

          {/* Refund Payment Mode */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
              {isHindi ? 'रिफंड भुगतान माध्यम:' : 'Refund Payment Mode:'}
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { key: 'Cash', label: isHindi ? '💵 नकद (रोकड़ गल्ला)' : '💵 Cash (Drawer)' },
                { key: 'UPI', label: isHindi ? '📱 यूपीआई / ऑनलाइन' : '📱 UPI / Online' },
                { key: 'Bank Transfer', label: isHindi ? '🏦 बैंक ट्रांसफर' : '🏦 Bank Transfer' }
              ].map(m => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setRefundForm(f => ({ ...f, refundPaymentMethod: m.key }))}
                  className={`py-2 px-3 text-xs font-bold rounded-xl border text-center transition-all cursor-pointer ${
                    refundForm.refundPaymentMethod === m.key
                      ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {/* Cancellation Reason */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
              {isHindi ? 'निरस्तीकरण का कारण:' : 'Cancellation Reason:'}
            </label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {(isHindi ? [
                'अतिथि का व्यक्तिगत कारण',
                'यात्रा योजना रद्द हुई',
                'कमरा नहीं लिया / वापस गए',
                'गलती से चेक-इन हुआ'
              ] : [
                'Guest emergency / personal issue',
                'Travel / trip cancelled',
                'Did not take room / left early',
                'Accidental check-in / mistake'
              ]).map(r => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRefundForm(f => ({ ...f, cancellationReason: r }))}
                  className="text-[10px] font-semibold px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition-colors cursor-pointer"
                >
                  {r}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={refundForm.cancellationReason}
              onChange={(e) => setRefundForm(f => ({ ...f, cancellationReason: e.target.value }))}
              placeholder={isHindi ? "कारण दर्ज करें..." : "Enter cancellation reason..."}
              className="w-full px-3 py-2 text-xs text-slate-800 bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-slate-900 focus:outline-hidden"
            />
          </div>

          {/* Housekeeping Checkbox - DEFAULT UNCHECKED */}
          <div className="flex items-center gap-2 pt-1">
            <input
              type="checkbox"
              id="markRoomDirty"
              checked={Boolean(refundForm.markRoomDirty)}
              onChange={(e) => setRefundForm(f => ({ ...f, markRoomDirty: e.target.checked }))}
              className="h-4 w-4 text-slate-900 border-slate-300 rounded-sm focus:ring-slate-900 cursor-pointer"
            />
            <label htmlFor="markRoomDirty" className="text-xs font-semibold text-slate-700 cursor-pointer">
              {isHindi 
                ? 'कमरे को सफाई के लिए चिह्नित करें (Housekeeping Dirty)' 
                : 'Mark room as Dirty for Housekeeping cleaning'}
            </label>
          </div>

          {/* Summary / Accounting Impact Note */}
          <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-2xl text-[11px] text-amber-900 space-y-1">
            <div className="flex items-center gap-1.5 font-bold">
              <Sparkles size={13} className="text-amber-600" />
              <span>{isHindi ? 'वित्तीय एवं रोकड़ बही प्रभाव:' : 'Accounting & Cash Drawer Impact:'}</span>
            </div>
            <p>
              • {isHindi 
                ? `कमरा ${stay.room?.roomNumber} तुरंत उपलब्ध (खाली) हो जाएगा।` 
                : `Room ${stay.room?.roomNumber} will become Available immediately.`}
            </p>
            {Number(refundForm.refundAmount) > 0 ? (
              <p>
                • {isHindi 
                  ? `₹${refundForm.refundAmount} का खर्च दैनिक रोकड़ बही में ${refundForm.refundPaymentMethod} माध्यम से दर्ज होगा जिससे गल्ला सटीक रहेगा।` 
                  : `₹${refundForm.refundAmount} expense outflow will be recorded in Daily Register under ${refundForm.refundPaymentMethod} so physical cash drawer matches.`}
              </p>
            ) : (
              <p>
                • {isHindi 
                  ? `कोई रिफंड नहीं दिया गया — संपूर्ण ₹${stay.paidAmount} होटल की रिटेंशन आय रहेगा।` 
                  : `No refund issued — entire ₹${stay.paidAmount} is retained as hotel cancellation revenue.`}
              </p>
            )}
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowRefundModal(false);
              }}
              disabled={isRefunding}
              className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-xl transition-all cursor-pointer"
            >
              {isHindi ? 'रद्द करें' : 'Back'}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleProcessRefund();
              }}
              disabled={isRefunding || Number(refundForm.refundAmount) > Number(stay.paidAmount || 0)}
              className="px-5 py-2 text-xs font-black uppercase tracking-wider text-white bg-amber-600 hover:bg-amber-700 rounded-xl transition-all shadow-md active:scale-95 cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
            >
              {isRefunding ? (
                <span>{isHindi ? 'प्रक्रिया जारी...' : 'Processing Refund...'}</span>
              ) : (
                <>
                  <RotateCcw size={13} />
                  <span>{isHindi ? 'रिफंड एवं कैंसिलेशन सुरक्षित करें' : 'Confirm Cancellation & Refund'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>,
      document.body
    )}

    {/* 🎉 CUSTOM CANCELLATION SUCCESS MODAL (NO BROWSER POPUPS!) */}
    {cancellationSuccessData && createPortal(
      <div 
        className="fixed inset-0 z-[100000] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in"
        onClick={(e) => {
          e.stopPropagation();
          setCancellationSuccessData(null);
          if (onChanged) onChanged();
          onClose();
        }}
      >
        <div 
          className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-in zoom-in-95 text-center"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto shadow-sm">
            <CheckCircle2 size={36} />
          </div>

          <div>
            <h3 className="text-lg font-black text-slate-900">
              {isHindi ? 'बुकिंग सफलतापूर्वक रद्द हो गई' : 'Booking Cancelled Successfully'}
            </h3>
            <p className="text-xs text-slate-500 font-semibold mt-1">
              {isHindi ? 'कमरा' : 'Room'} {cancellationSuccessData.stay?.room?.roomNumber || 'Room'} • {cancellationSuccessData.stay?.guest?.fullName || (isHindi ? 'अतिथि' : 'Guest')}
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-xs space-y-2 text-left">
            <div className="flex justify-between">
              <span className="text-slate-500 font-semibold">{isHindi ? 'अतिथि को रिफंड:' : 'Refund to Guest:'}</span>
              <span className="font-mono font-black text-emerald-700">₹{cancellationSuccessData.refundAmount} ({cancellationSuccessData.refundPaymentMethod})</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 font-semibold">{isHindi ? 'कैंसिलेशन शुल्क:' : 'Cancellation Fee:'}</span>
              <span className="font-mono font-bold text-amber-700">₹{cancellationSuccessData.cancellationCharge}</span>
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-2">
              <span className="text-slate-500 font-semibold">{isHindi ? 'कमरा स्थिति:' : 'Room Status:'}</span>
              <span className="font-bold text-emerald-600">{isHindi ? 'उपलब्ध (Available)' : 'Available (Free)'}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => {
                try {
                  printCancellationVoucher({
                    stay: cancellationSuccessData.stay,
                    guest: cancellationSuccessData.stay?.guest,
                    hostel: cancellationSuccessData.stay?.hostel,
                    refundAmount: cancellationSuccessData.refundAmount,
                    cancellationCharge: cancellationSuccessData.cancellationCharge,
                    refundPaymentMethod: cancellationSuccessData.refundPaymentMethod,
                    cancellationReason: cancellationSuccessData.cancellationReason,
                    receptionistName: cancellationSuccessData.receptionistName
                  });
                } catch (_) {}
                setCancellationSuccessData(null);
                if (onChanged) onChanged();
                onClose();
              }}
              className="flex-1 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black uppercase tracking-wider rounded-xl transition-all shadow-md active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Printer size={14} />
              <span>{isHindi ? 'वाउचर प्रिंट करें' : 'Print Voucher'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCancellationSuccessData(null);
                if (onChanged) onChanged();
                onClose();
              }}
              className="py-2.5 px-5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-all cursor-pointer"
            >
              {isHindi ? 'पूर्ण (Done)' : 'Done'}
            </button>
          </div>
        </div>
      </div>,
      document.body
    )}

    {/* ✂️ DOCUMENT AUTO-CROP & MAGIC ENHANCER MODAL */}
    <DocumentCropModal
      isOpen={cropModalData.isOpen}
      onClose={() => setCropModalData(d => ({ ...d, isOpen: false }))}
      imageSrc={cropModalData.imageSrc}
      title={`Clean & Enhance ${cropModalData.side === 'front' ? 'Front' : 'Back'} ID Card`}
      onApply={handleApplyCropResult}
    />
  </div>,
  document.body
);
};

export default StayManageModal;











































