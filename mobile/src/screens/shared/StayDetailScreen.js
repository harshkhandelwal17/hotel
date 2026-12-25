import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Modal,
  Alert,
  Linking,
  Share,
  RefreshControl,
  Image,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { api, resolveImageUrl, clearMemoryCache } from '../../config/api';
import { COLORS, SHADOWS, fmtINR, fmtDate, hapticTap } from '../../theme/tokens';
import { ScreenHeader, StatusPill, PrimaryButton, InputField, SectionTitle, EmptyState } from '../../components/UI';

const CHARGE_CATEGORIES = ['Food', 'Beverage', 'Laundry', 'Extra Bed', 'Late Checkout', 'Other'];
const PAY_METHODS = ['Cash', 'UPI', 'Card', 'Bank Transfer', 'Mixed'];

export default function StayDetailScreen() {
  const navigation = useNavigation();
  const route = useRoute();
  const { stayId } = route.params;

  const [stay, setStay] = useState(null);
  const [groupStays, setGroupStays] = useState([]);
  const [payments, setPayments] = useState([]);
  const [vacantRooms, setVacantRooms] = useState([]);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');

  // Action Modals
  const [modalType, setModalType] = useState(null); // charge | payment | extend | shift | checkout | cancel
  const [zoomImgUri, setZoomImgUri] = useState(null);
  const [busy, setBusy] = useState(false);

  // Split & Checkout Extra Charge
  const [splitCash, setSplitCash] = useState('');
  const [splitUpi, setSplitUpi] = useState('');
  const [splitCard, setSplitCard] = useState('');
  const [checkoutExtra, setCheckoutExtra] = useState('0');
  const [checkoutExtraNote, setCheckoutExtraNote] = useState('Late Checkout / Extra');
  const [cancelReason, setCancelReason] = useState('Guest cancelled stay');
  const [cancelFee, setCancelFee] = useState('0');

  // Form states
  const [chargeDesc, setChargeDesc] = useState('');
  const [chargeCat, setChargeCat] = useState('Food');
  const [chargeAmt, setChargeAmt] = useState('');

  const [payAmt, setPayAmt] = useState('');
  const [payMethod, setPayMethod] = useState('Cash');
  const [payNote, setPayNote] = useState('');

  const [extendDays, setExtendDays] = useState('1');
  const [extendExtraAmt, setExtendExtraAmt] = useState('0');

  const [shiftRoomId, setShiftRoomId] = useState('');
  const [shiftReason, setShiftReason] = useState('Guest request / Upgrade');
  const [shiftAdj, setShiftAdj] = useState('0');

  const loadStay = useCallback(async () => {
    setLoadError('');
    try {
      const res = await api.get(`/api/stays/${stayId}`);
      const payload = res.data?.data;
      const s = payload?.stay || payload;
      const payList = Array.isArray(payload?.payments)
        ? payload.payments
        : Array.isArray(res.data?.payments)
        ? res.data.payments
        : [];
      setStay(s || null);
      setPayments(payList);

      if (s?.groupId) {
        try {
          const gRes = await api.get(`/api/stays/group/${s.groupId}`);
          setGroupStays(Array.isArray(gRes.data?.data?.stays) ? gRes.data.data.stays : [s]);
          if (Array.isArray(gRes.data?.data?.payments)) {
            setPayments(gRes.data.data.payments);
          }
        } catch (_) {
          setGroupStays([s]);
        }
      } else if (s) {
        setGroupStays([s]);
      }

      if (s?.hostel?._id || s?.hostel) {
        const hId = s.hostel?._id || s.hostel;
        const rRes = await api.get(`/api/rooms?vacantOnly=true&hostel=${hId}`).catch(() => null);
        setVacantRooms((rRes?.data?.data || []).filter((r) => r.status === 'Active'));
      }
    } catch (err) {
      const msg = err?.response?.data?.message || err.message || 'Failed to load stay';
      setLoadError(msg);
      Alert.alert('Error', msg);
    }
  }, [stayId]);

  useFocusEffect(
    useCallback(() => {
      loadStay();
    }, [loadStay])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadStay();
    setRefreshing(false);
  };

  if (!stay) {
    return (
      <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
        <ScreenHeader title={loadError ? 'Stay Unavailable' : 'Loading Folio...'} onBack={() => navigation.goBack()} />
        {!!loadError && (
          <View style={{ padding: 20 }}>
            <EmptyState
              icon="alert-circle-outline"
              title="Could not load stay folio"
              subtitle={loadError}
              action={<PrimaryButton title="Retry" icon="refresh-outline" onPress={loadStay} />}
            />
          </View>
        )}
      </View>
    );
  }

  const isGroup = Boolean(stay.groupId && groupStays.length > 1);
  const nonCancelledGroupStays = isGroup
    ? groupStays.filter((x) => x.status !== 'Cancelled')
    : [stay];
  const totalBill = isGroup
    ? nonCancelledGroupStays.reduce((sum, x) => sum + (Number(x.totalAmount) || 0), 0)
    : Number(stay.totalAmount) || 0;
  const totalPaid = isGroup
    ? nonCancelledGroupStays.reduce((sum, x) => sum + (Number(x.paidAmount) || 0), 0)
    : Number(stay.paidAmount) || 0;
  const balanceDue = Math.max(0, Math.round((totalBill - totalPaid) * 100) / 100);
  const isClosed = ['Checked Out', 'Cancelled'].includes(stay.status);
  const invNumber = isGroup
    ? stay.mergedGstInvoiceNumber || stay.mergedNonGstInvoiceNumber
    : stay.gstInvoiceNumber || stay.nonGstInvoiceNumber;
  const allCharges = isGroup
    ? nonCancelledGroupStays.flatMap((gs) =>
        (gs.charges || []).map((ch) => ({
          ...ch,
          _stayId: gs._id,
          _roomNumber: gs.room?.roomNumber,
        }))
      )
    : (stay.charges || []).map((ch) => ({ ...ch, _stayId: stay._id }));

  const buildBillText = () => {
    const hotelName = stay.hostel?.name || 'Hotel';
    const roomsList = groupStays.map((x) => x.room?.roomNumber).filter(Boolean).join(', ');
    return [
      `🏨 *${hotelName}* - Stay Folio`,
      `────────────────────`,
      `👤 *Guest:* ${stay.guest?.fullName || 'Guest'}`,
      invNumber ? `🧾 *Invoice No:* ${invNumber}` : '',
      `🛏️ *Room(s):* ${roomsList}`,
      `📅 *Check-In:* ${fmtDate(stay.checkInDate, true)}`,
      `📅 *Check-Out:* ${fmtDate(stay.actualCheckOutDate || stay.expectedCheckOutDate, true)}`,
      stay.gstApplied ? `🏛️ *GST (${stay.gstRate || 12}%):* ${fmtINR(stay.taxAmount)}` : '',
      `💰 *Total Bill:* ${fmtINR(totalBill)}`,
      `✅ *Paid:* ${fmtINR(totalPaid)}`,
      balanceDue > 0 ? `⚠️ *Balance Due:* ${fmtINR(balanceDue)}` : `🎉 *Status:* Settled & Paid ✓`,
      `────────────────────`,
      `Thank you for staying with us! 🙏`,
    ]
      .filter(Boolean)
      .join('\n');
  };

  const shareWhatsAppBill = () => {
    const raw = String(stay.guest?.mobileNumber || '').replace(/\D/g, '');
    if (!raw) {
      Alert.alert('No Mobile Number', 'Guest phone number is missing.');
      return;
    }
    const phone = raw.length === 10 ? `91${raw}` : raw;
    Linking.openURL(`https://wa.me/${phone}?text=${encodeURIComponent(buildBillText())}`);
  };

  const shareSystemReceipt = async () => {
    try {
      await Share.share({
        title: `${stay.hostel?.name || 'NXHotel'} Folio Receipt`,
        message: buildBillText(),
      });
    } catch (_) {}
  };

  const handleAssignInvoice = async () => {
    setBusy(true);
    try {
      if (isGroup) {
        await api.post('/api/stays/group-invoice-number', {
          stayIds: nonCancelledGroupStays.map((s) => s._id),
          gstEnabled: Boolean(stay.gstApplied),
        });
      } else {
        await api.post(`/api/stays/${stay._id}/invoice-number`, {
          gstEnabled: Boolean(stay.gstApplied),
        });
      }
      clearMemoryCache();
      hapticTap('success');
      await loadStay();
    } catch (err) {
      Alert.alert('Invoice Error', err?.response?.data?.message || err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleAddCharge = async () => {
    const amt = Number(chargeAmt) || 0;
    if (!chargeDesc.trim() || amt <= 0) {
      Alert.alert('Required', 'Enter charge description and valid amount.');
      return;
    }
    setBusy(true);
    try {
      await api.post(`/api/stays/${stay._id}/charges`, {
        description: chargeDesc.trim(),
        category: chargeCat,
        amount: amt,
        quantity: 1,
      });
      hapticTap('success');
      setChargeDesc('');
      setChargeAmt('');
      setModalType(null);
      await loadStay();
    } catch (err) {
      Alert.alert('Failed', err?.response?.data?.message || err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleAddPayment = async () => {
    const amt = Number(payAmt) || 0;
    if (amt <= 0) {
      Alert.alert('Invalid Amount', 'Enter a payment amount greater than zero.');
      return;
    }
    let splitPayments;
    if (payMethod === 'Mixed') {
      const c = Number(splitCash) || 0;
      const u = Number(splitUpi) || 0;
      const cd = Number(splitCard) || 0;
      if (Math.abs(c + u + cd - amt) > 0.5) {
        Alert.alert('Split Mismatch', `Cash (${c}) + UPI (${u}) + Card (${cd}) must equal ₹${amt}.`);
        return;
      }
      splitPayments = [
        ...(c > 0 ? [{ paymentMethod: 'Cash', amount: c }] : []),
        ...(u > 0 ? [{ paymentMethod: 'UPI', amount: u }] : []),
        ...(cd > 0 ? [{ paymentMethod: 'Card', amount: cd }] : []),
      ];
    }
    setBusy(true);
    try {
      if (isGroup) {
        await api.post(`/api/stays/group/${stay.groupId}/payments`, {
          amount: amt,
          paymentMethod: payMethod,
          splitPayments,
          notes: payNote.trim() || 'Mobile Payment',
        });
      } else {
        await api.post(`/api/stays/${stay._id}/payments`, {
          amount: amt,
          paymentMethod: payMethod,
          splitPayments,
          notes: payNote.trim() || 'Mobile Payment',
        });
      }
      hapticTap('success');
      setPayAmt('');
      setPayNote('');
      setSplitCash('');
      setSplitUpi('');
      setSplitCard('');
      setModalType(null);
      await loadStay();
    } catch (err) {
      Alert.alert('Failed', err?.response?.data?.message || err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleExtend = async () => {
    const days = Math.max(1, Number(extendDays) || 1);
    const extraAmt = Math.max(0, Number(extendExtraAmt) || 0);
    const baseOut = new Date(stay.expectedCheckOutDate || Date.now());
    const nextOut = new Date(baseOut.getTime() + days * 24 * 3600 * 1000);
    setBusy(true);
    try {
      if (isGroup) {
        await api.post(`/api/stays/group/${stay.groupId}/extend`, {
          newCheckOutDate: nextOut.toISOString(),
          additionalRent: extraAmt,
        });
      } else {
        await api.post(`/api/stays/${stay._id}/extend`, {
          newCheckOutDate: nextOut.toISOString(),
          additionalRent: extraAmt,
        });
      }
      hapticTap('success');
      setModalType(null);
      await loadStay();
    } catch (err) {
      Alert.alert('Extend Failed', err?.response?.data?.message || err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleShiftRoom = async () => {
    if (!shiftRoomId) {
      Alert.alert('Select Room', 'Pick a vacant target room first.');
      return;
    }
    setBusy(true);
    try {
      await api.post(`/api/stays/${stay._id}/shift`, {
        newRoomId: shiftRoomId,
        reason: shiftReason.trim() || 'Guest Request',
        priceAdjustment: Number(shiftAdj) || 0,
      });
      hapticTap('success');
      setModalType(null);
      await loadStay();
    } catch (err) {
      Alert.alert('Shift Failed', err?.response?.data?.message || err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleCheckout = async () => {
    const extraAmt = Math.max(0, Number(checkoutExtra) || 0);
    const finalDue = balanceDue + extraAmt;
    let splitPayments;
    if (payMethod === 'Mixed' && finalDue > 0) {
      const c = Number(splitCash) || 0;
      const u = Number(splitUpi) || 0;
      const cd = Number(splitCard) || 0;
      if (Math.abs(c + u + cd - finalDue) > 0.5) {
        Alert.alert('Split Mismatch', `Cash (${c}) + UPI (${u}) + Card (${cd}) must equal ₹${finalDue}.`);
        return;
      }
      splitPayments = [
        ...(c > 0 ? [{ paymentMethod: 'Cash', amount: c }] : []),
        ...(u > 0 ? [{ paymentMethod: 'UPI', amount: u }] : []),
        ...(cd > 0 ? [{ paymentMethod: 'Card', amount: cd }] : []),
      ];
    }

    setBusy(true);
    try {
      if (isGroup) {
        if (extraAmt > 0) {
          await api.post(`/api/stays/${stay._id}/charges`, {
            description: checkoutExtraNote.trim() || 'Checkout charges',
            category: 'Other',
            amount: extraAmt,
            quantity: 1,
          });
        }
        await api.post(`/api/stays/group/${stay.groupId}/checkout`, {
          checkoutPayment: finalDue,
          paymentMethod: payMethod,
          splitPayments,
        });
      } else {
        await api.post(`/api/stays/${stay._id}/checkout`, {
          checkoutPayment: finalDue,
          paymentMethod: payMethod,
          splitPayments,
          additionalCharges: extraAmt,
          additionalChargesNote: checkoutExtraNote.trim() || 'Checkout charges',
        });
      }
      clearMemoryCache();
      hapticTap('success');
      setModalType(null);
      setCheckoutExtra('0');
      await loadStay();
      Alert.alert('Check-Out Complete', 'Official Invoice generated and WhatsApp PDF triggered (if enabled).');
    } catch (err) {
      Alert.alert('Checkout Failed', err?.response?.data?.message || err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCharge = (chargeId) => {
    if (isGroup) return;
    Alert.alert('Remove Charge?', 'Remove this extra charge from folio?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.delete(`/api/stays/${stay._id}/charges/${chargeId}`);
            hapticTap('success');
            await loadStay();
          } catch (err) {
            Alert.alert('Error', err?.response?.data?.message || err.message);
          }
        },
      },
    ]);
  };

  const handleCancelRefund = async () => {
    const fee = Math.max(0, Number(cancelFee) || 0);
    const stayPaid = Number(stay.paidAmount) || 0;
    const refundAmt = Math.max(0, Math.round((stayPaid - fee) * 100) / 100);
    setBusy(true);
    try {
      await api.post(`/api/stays/${stay._id}/cancel-refund`, {
        cancellationReason: cancelReason.trim() || 'Cancelled from mobile',
        cancellationCharge: fee,
        refundAmount: refundAmt,
        refundPaymentMethod: 'Cash',
      });
      hapticTap('success');
      setModalType(null);
      await loadStay();
      Alert.alert('Stay Cancelled', refundAmt > 0 ? `Refunded ${fmtINR(refundAmt)}.` : 'Stay marked cancelled.');
    } catch (err) {
      Alert.alert('Failed', err?.response?.data?.message || err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScreenHeader
        title={`Room ${groupStays.map((x) => x.room?.roomNumber).filter(Boolean).join(', ')} Folio`}
        subtitle={stay.guest?.fullName || 'Guest Folio'}
        onBack={() => navigation.goBack()}
        rightAction={
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <TouchableOpacity onPress={shareSystemReceipt} style={[styles.waBtn, { backgroundColor: COLORS.surfaceAlt }]}>
              <Ionicons name="share-outline" size={16} color={COLORS.ink} />
            </TouchableOpacity>
            <TouchableOpacity onPress={shareWhatsAppBill} style={styles.waBtn}>
              <Ionicons name="logo-whatsapp" size={16} color={COLORS.emerald} />
            </TouchableOpacity>
          </View>
        }
      />

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 110 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {/* Summary Card */}
        <View style={[styles.summaryCard, SHADOWS.card]}>
          <View style={styles.sumTop}>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
                <StatusPill
                  label={stay.status}
                  tone={
                    stay.status === 'Checked Out'
                      ? 'emerald'
                      : ['Overdue', 'Cancelled'].includes(stay.status)
                      ? 'rose'
                      : stay.status === 'Checkout Due'
                      ? 'amber'
                      : 'indigo'
                  }
                />
                {isGroup && <StatusPill label={`Group (${groupStays.length} Rooms)`} tone="blue" />}
                {invNumber && <StatusPill label={invNumber} tone="slate" />}
              </View>
              <Text style={styles.guestBig}>{stay.guest?.fullName || 'Guest'}</Text>
              <Text style={styles.guestSub}>
                +91 {stay.guest?.mobileNumber || '-'}
                {stay.companyName ? ` • ${stay.companyName}` : ''}
              </Text>
            </View>

            {!!stay.guest?.mobileNumber && (
              <TouchableOpacity
                onPress={() => Linking.openURL(`tel:${stay.guest.mobileNumber}`)}
                style={styles.callBtn}
              >
                <Ionicons name="call" size={18} color="#FFF" />
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.datesBox}>
            <View style={{ flex: 1 }}>
              <Text style={styles.dateLbl}>CHECK-IN</Text>
              <Text style={styles.dateVal}>{fmtDate(stay.checkInDate, true)}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.dateLbl}>{stay.status === 'Checked Out' ? 'CHECKED OUT' : 'EXPECTED OUT'}</Text>
              <Text style={styles.dateVal}>
                {fmtDate(stay.actualCheckOutDate || stay.expectedCheckOutDate, true)}
              </Text>
            </View>
          </View>

          <View style={styles.moneyGrid}>
            <View style={styles.moneyCol}>
              <Text style={styles.moneyLbl}>Total Bill</Text>
              <Text style={styles.moneyVal}>{fmtINR(totalBill)}</Text>
            </View>
            <View style={styles.moneyCol}>
              <Text style={styles.moneyLbl}>Paid</Text>
              <Text style={[styles.moneyVal, { color: COLORS.emerald }]}>{fmtINR(totalPaid)}</Text>
            </View>
            <View style={styles.moneyCol}>
              <Text style={styles.moneyLbl}>Balance Due</Text>
              <Text style={[styles.moneyVal, { color: balanceDue > 0 ? COLORS.rose : COLORS.emerald }]}>
                {fmtINR(balanceDue)}
              </Text>
            </View>
          </View>

          {(stay.gstApplied || stay.gstin || stay.billingAddress) && (
            <View style={styles.taxMetaRow}>
              {stay.gstApplied && (
                <Text style={styles.taxMetaTxt}>
                  GST ({stay.gstRate || 12}% {stay.gstType || 'incl.'}): {fmtINR(stay.taxAmount)}
                </Text>
              )}
              {!!stay.gstin && <Text style={styles.taxMetaTxt}>Customer GSTIN: {stay.gstin}</Text>}
              {!!stay.billingAddress && <Text style={styles.taxMetaTxt}>{stay.billingAddress}</Text>}
            </View>
          )}
        </View>

        {/* Guest ID & Co-Guests Verification Card */}
        {(stay.guest?.idProofNumber || stay.guest?.idProofImage || stay.guest?.idProofImageBack || (stay.coGuests || []).length > 0) && (
          <View style={[styles.idCard, SHADOWS.card]}>
            <Text style={styles.idCardTitle}>Guest ID & Co-Occupants</Text>
            {!!(stay.guest?.idProofType || stay.guest?.idProofNumber) && (
              <Text style={styles.idNumTxt}>
                {stay.guest?.idProofType || 'ID'}: {stay.guest?.idProofNumber || 'Uploaded'}
              </Text>
            )}
            {(stay.guest?.idProofImage || stay.guest?.idProofImageBack) && (
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                {[stay.guest?.idProofImage, stay.guest?.idProofImageBack]
                  .filter(Boolean)
                  .map((rawUri, idx) => {
                    const uri = resolveImageUrl(rawUri);
                    return uri ? (
                      <TouchableOpacity key={idx} onPress={() => setZoomImgUri(uri)} activeOpacity={0.85}>
                        <Image source={{ uri }} style={styles.idThumb} />
                        <Text style={styles.idThumbLbl}>{idx === 0 ? 'Front ID' : 'Back ID'}</Text>
                      </TouchableOpacity>
                    ) : null;
                  })}
              </View>
            )}
            {(stay.coGuests || []).length > 0 && (
              <Text style={styles.coGuestsTxt}>
                Co-Guests: {stay.coGuests.map((cg) => cg?.fullName).filter(Boolean).join(', ')}
              </Text>
            )}
          </View>
        )}

        {/* Action Grid for Active Stays */}
        {!isClosed && (
          <View style={styles.actionGrid}>
            <TouchableOpacity
              onPress={() => {
                hapticTap();
                setModalType('charge');
              }}
              style={[styles.actTile, SHADOWS.card]}
            >
              <Ionicons name="add-circle-outline" size={22} color={COLORS.accent} />
              <Text style={styles.actTxt}>Add Charge</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => {
                hapticTap();
                setPayAmt(balanceDue > 0 ? String(balanceDue) : '');
                setModalType('payment');
              }}
              style={[styles.actTile, SHADOWS.card]}
            >
              <Ionicons name="cash-outline" size={22} color={COLORS.emerald} />
              <Text style={styles.actTxt}>Pay Advance</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => {
                hapticTap();
                setModalType('extend');
              }}
              style={[styles.actTile, SHADOWS.card]}
            >
              <Ionicons name="time-outline" size={22} color={COLORS.amber} />
              <Text style={styles.actTxt}>Extend Stay</Text>
            </TouchableOpacity>

            {!isGroup && (
              <TouchableOpacity
                onPress={() => {
                  hapticTap();
                  setModalType('shift');
                }}
                style={[styles.actTile, SHADOWS.card]}
              >
                <Ionicons name="swap-horizontal-outline" size={22} color={COLORS.blue} />
                <Text style={styles.actTxt}>Shift Room</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* Group Rooms Breakdown */}
        {isGroup && (
          <>
            <SectionTitle title={`Group Rooms (${groupStays.length})`} />
            {groupStays.map((gs) => (
              <View key={gs._id} style={[styles.listRow, SHADOWS.card]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>
                    Room {gs.room?.roomNumber} • {gs.guest?.fullName || 'Guest'}
                  </Text>
                  <Text style={styles.rowSub}>
                    Tariff: {fmtINR(gs.totalAmount)} • Paid: {fmtINR(gs.paidAmount)}
                  </Text>
                </View>
                <StatusPill label={gs.status} tone={gs.status === 'Checked Out' ? 'emerald' : 'indigo'} />
              </View>
            ))}
          </>
        )}

        {/* Extra Charges */}
        <SectionTitle title="Itemized Extra Charges" />
        {allCharges.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyTxt}>No extra food, laundry, or bed charges posted yet.</Text>
          </View>
        ) : (
          allCharges.map((ch, idx) => (
            <View key={ch._id || idx} style={[styles.listRow, SHADOWS.card]}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>
                  {ch._roomNumber ? `Rm ${ch._roomNumber} • ` : ''}
                  {ch.description}
                </Text>
                <Text style={styles.rowSub}>
                  {ch.category || 'Other'} • Qty {ch.quantity || 1} • {fmtDate(ch.date, true)}
                </Text>
              </View>
              <Text style={styles.rowAmt}>{fmtINR(ch.amount)}</Text>
              {!isClosed && !isGroup && ch._id && (
                <TouchableOpacity onPress={() => handleDeleteCharge(ch._id)} style={{ padding: 4 }}>
                  <Ionicons name="trash-outline" size={16} color={COLORS.rose} />
                </TouchableOpacity>
              )}
            </View>
          ))
        )}

        {/* Payment Log */}
        <SectionTitle title={`Payments Recorded (${payments.length})`} />
        {payments.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyTxt}>No payments recorded yet.</Text>
          </View>
        ) : (
          payments.map((p, idx) => (
            <View key={p._id || idx} style={[styles.listRow, SHADOWS.card]}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{p.paymentMethod || 'Cash'}</Text>
                <Text style={styles.rowSub}>
                  {p.notes || 'Payment'} • {fmtDate(p.paymentDate || p.createdAt, true)}
                </Text>
              </View>
              <Text style={[styles.rowAmt, { color: COLORS.emerald }]}>+{fmtINR(p.amount)}</Text>
            </View>
          ))
        )}

        {!isClosed ? (
          <View style={{ gap: 10, marginTop: 18 }}>
            <PrimaryButton
              title={
                balanceDue > 0
                  ? `Collect ${fmtINR(balanceDue)} & Check Out`
                  : 'Complete Check-Out'
              }
              icon="exit-outline"
              variant="rose"
              onPress={() => {
                hapticTap();
                setModalType('checkout');
              }}
            />
            {!isGroup && (
              <PrimaryButton
                title="Cancel Stay & Process Refund"
                icon="close-circle-outline"
                variant="outline"
                onPress={() => setModalType('cancel')}
              />
            )}
          </View>
        ) : (
          <View style={{ gap: 10, marginTop: 18 }}>
            {!invNumber && stay.status === 'Checked Out' && (
              <PrimaryButton
                title="Generate Official Invoice Number"
                icon="document-text-outline"
                variant="indigo"
                loading={busy}
                onPress={handleAssignInvoice}
              />
            )}
            <PrimaryButton
              title="Share Bill on WhatsApp"
              icon="logo-whatsapp"
              variant="emerald"
              onPress={shareWhatsAppBill}
            />
            <PrimaryButton
              title="Share / Print Tax Receipt"
              icon="share-outline"
              variant="outline"
              onPress={shareSystemReceipt}
            />
          </View>
        )}
      </ScrollView>

      {/* Shared Action Modal */}
      <Modal
        visible={Boolean(modalType)}
        transparent
        animationType="slide"
        onRequestClose={() => setModalType(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={styles.modalSheet}>
            <View style={styles.modalHead}>
              <Text style={styles.modalTitle}>
                {modalType === 'charge'
                  ? 'Add Extra Charge'
                  : modalType === 'payment'
                  ? 'Record Guest Payment'
                  : modalType === 'extend'
                  ? 'Extend Stay Duration'
                  : modalType === 'shift'
                  ? 'Shift to Another Room'
                  : modalType === 'cancel'
                  ? 'Cancel Stay & Refund'
                  : 'Confirm Check-Out & Settlement'}
              </Text>
              <TouchableOpacity onPress={() => setModalType(null)}>
                <Ionicons name="close" size={22} color={COLORS.ink} />
              </TouchableOpacity>
            </View>

            {modalType === 'charge' && (
              <>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                  {CHARGE_CATEGORIES.map((cat) => (
                    <TouchableOpacity
                      key={cat}
                      onPress={() => setChargeCat(cat)}
                      style={[styles.chip, chargeCat === cat && styles.chipActive]}
                    >
                      <Text style={[styles.chipTxt, chargeCat === cat && { color: '#FFF' }]}>{cat}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
                <InputField
                  label="Description *"
                  value={chargeDesc}
                  onChangeText={setChargeDesc}
                  placeholder="e.g. Mineral Water x2, Dinner Thali, Extra Bed"
                />
                <InputField
                  label="Amount (₹) *"
                  value={chargeAmt}
                  onChangeText={setChargeAmt}
                  keyboardType="numeric"
                  placeholder="250"
                />
                <PrimaryButton title="Post Charge to Folio" loading={busy} onPress={handleAddCharge} />
              </>
            )}

            {modalType === 'payment' && (
              <>
                <InputField
                  label="Amount (₹) *"
                  value={payAmt}
                  onChangeText={setPayAmt}
                  keyboardType="numeric"
                  placeholder={String(balanceDue)}
                />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                  {PAY_METHODS.map((pm) => (
                    <TouchableOpacity
                      key={pm}
                      onPress={() => setPayMethod(pm)}
                      style={[styles.chip, payMethod === pm && styles.chipActive]}
                    >
                      <Text style={[styles.chipTxt, payMethod === pm && { color: '#FFF' }]}>{pm}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                {payMethod === 'Mixed' && (
                  <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
                    <InputField label="Cash" value={splitCash} onChangeText={setSplitCash} keyboardType="numeric" style={{ flex: 1 }} />
                    <InputField label="UPI" value={splitUpi} onChangeText={setSplitUpi} keyboardType="numeric" style={{ flex: 1 }} />
                    <InputField label="Card" value={splitCard} onChangeText={setSplitCard} keyboardType="numeric" style={{ flex: 1 }} />
                  </View>
                )}
                <InputField
                  label="Notes"
                  value={payNote}
                  onChangeText={setPayNote}
                  placeholder="UPI Ref / Advance note"
                />
                <PrimaryButton title="Record Payment" variant="emerald" loading={busy} onPress={handleAddPayment} />
              </>
            )}

            {modalType === 'extend' && (
              <>
                <InputField
                  label="Extend by Days"
                  value={extendDays}
                  onChangeText={setExtendDays}
                  keyboardType="numeric"
                />
                <InputField
                  label="Additional Tariff Amount (₹)"
                  value={extendExtraAmt}
                  onChangeText={setExtendExtraAmt}
                  keyboardType="numeric"
                />
                <PrimaryButton title="Confirm Extension" variant="indigo" loading={busy} onPress={handleExtend} />
              </>
            )}

            {modalType === 'shift' && (
              <>
                <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.muted, marginBottom: 8 }}>
                  Pick Target Vacant Room:
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                  {vacantRooms.map((rm) => (
                    <TouchableOpacity
                      key={rm._id}
                      onPress={() => setShiftRoomId(rm._id)}
                      style={[styles.chip, shiftRoomId === rm._id && styles.chipActive]}
                    >
                      <Text style={[styles.chipTxt, shiftRoomId === rm._id && { color: '#FFF' }]}>
                        Rm {rm.roomNumber} ({fmtINR(rm.price24h)})
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
                <InputField
                  label="Price Difference (+/- ₹)"
                  value={shiftAdj}
                  onChangeText={setShiftAdj}
                  keyboardType="numeric"
                />
                <InputField label="Reason" value={shiftReason} onChangeText={setShiftReason} />
                <PrimaryButton title="Confirm Room Shift" loading={busy} onPress={handleShiftRoom} />
              </>
            )}

            {modalType === 'checkout' && (
              <>
                <View style={styles.checkoutSummary}>
                  <Text style={styles.chkLbl}>Final Balance Due at Checkout</Text>
                  <Text style={styles.chkAmt}>{fmtINR(balanceDue + (Number(checkoutExtra) || 0))}</Text>
                </View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <InputField
                    label="Extra / Late Checkout (₹)"
                    value={checkoutExtra}
                    onChangeText={setCheckoutExtra}
                    keyboardType="numeric"
                    style={{ flex: 1 }}
                  />
                  <InputField
                    label="Note"
                    value={checkoutExtraNote}
                    onChangeText={setCheckoutExtraNote}
                    style={{ flex: 1 }}
                  />
                </View>
                {balanceDue + (Number(checkoutExtra) || 0) > 0 && (
                  <>
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: COLORS.muted, marginBottom: 8 }}>
                      Settlement Method:
                    </Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                      {PAY_METHODS.map((pm) => (
                        <TouchableOpacity
                          key={pm}
                          onPress={() => setPayMethod(pm)}
                          style={[styles.chip, payMethod === pm && styles.chipActive]}
                        >
                          <Text style={[styles.chipTxt, payMethod === pm && { color: '#FFF' }]}>{pm}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    {payMethod === 'Mixed' && (
                      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
                        <InputField label="Cash" value={splitCash} onChangeText={setSplitCash} keyboardType="numeric" style={{ flex: 1 }} />
                        <InputField label="UPI" value={splitUpi} onChangeText={setSplitUpi} keyboardType="numeric" style={{ flex: 1 }} />
                        <InputField label="Card" value={splitCard} onChangeText={setSplitCard} keyboardType="numeric" style={{ flex: 1 }} />
                      </View>
                    )}
                  </>
                )}
                <PrimaryButton
                  title={
                    balanceDue + (Number(checkoutExtra) || 0) > 0
                      ? `Settle ${fmtINR(balanceDue + (Number(checkoutExtra) || 0))} & Check Out`
                      : 'Finalize Check-Out'
                  }
                  variant="rose"
                  loading={busy}
                  onPress={handleCheckout}
                />
              </>
            )}

            {modalType === 'cancel' && (
              <>
                <InputField label="Cancellation Reason" value={cancelReason} onChangeText={setCancelReason} />
                <InputField label="Retention / Cancellation Fee (₹)" value={cancelFee} onChangeText={setCancelFee} keyboardType="numeric" />
                <Text style={{ fontSize: 12.5, fontWeight: '800', color: COLORS.emerald, marginBottom: 12 }}>
                  Refund to Guest: {fmtINR(Math.max(0, totalPaid - (Number(cancelFee) || 0)))}
                </Text>
                <PrimaryButton title="Confirm Cancel & Refund" variant="rose" loading={busy} onPress={handleCancelRefund} />
              </>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Fullscreen ID Photo Viewer */}
      <Modal visible={Boolean(zoomImgUri)} transparent animationType="fade" onRequestClose={() => setZoomImgUri(null)}>
        <View style={styles.zoomOverlay}>
          <TouchableOpacity onPress={() => setZoomImgUri(null)} style={styles.zoomClose}>
            <Ionicons name="close" size={26} color="#FFF" />
          </TouchableOpacity>
          {zoomImgUri && (
            <Image source={{ uri: zoomImgUri }} style={styles.zoomImg} resizeMode="contain" />
          )}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  waBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: COLORS.emeraldBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sumTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  guestBig: { fontSize: 19, fontWeight: '900', color: COLORS.ink },
  guestSub: { fontSize: 12.5, color: COLORS.muted, marginTop: 2 },
  callBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  datesBox: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: 12,
    padding: 12,
    marginTop: 14,
  },
  dateLbl: { fontSize: 10, fontWeight: '800', color: COLORS.muted },
  dateVal: { fontSize: 12.5, fontWeight: '800', color: COLORS.ink, marginTop: 2 },
  moneyGrid: {
    flexDirection: 'row',
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  moneyCol: { flex: 1 },
  moneyLbl: { fontSize: 11, fontWeight: '700', color: COLORS.muted },
  moneyVal: { fontSize: 16, fontWeight: '900', color: COLORS.ink, marginTop: 2 },
  actionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 14,
  },
  actTile: {
    flex: 1,
    minWidth: '46%',
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    padding: 13,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  actTxt: { fontSize: 13, fontWeight: '800', color: COLORS.ink },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 8,
  },
  rowTitle: { fontSize: 13.5, fontWeight: '800', color: COLORS.ink },
  rowSub: { fontSize: 11.5, color: COLORS.muted, marginTop: 2 },
  rowAmt: { fontSize: 14, fontWeight: '900', color: COLORS.ink },
  emptyBox: {
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  emptyTxt: { fontSize: 12, color: COLORS.muted, textAlign: 'center' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.52)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 34,
  },
  modalHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  modalTitle: { fontSize: 17, fontWeight: '900', color: COLORS.ink },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 99,
    backgroundColor: COLORS.surfaceAlt,
    marginRight: 7,
  },
  chipActive: { backgroundColor: COLORS.primary },
  chipTxt: { fontSize: 12, fontWeight: '700', color: COLORS.ink },
  checkoutSummary: {
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: 14,
    padding: 16,
    alignItems: 'center',
    marginBottom: 14,
  },
  chkLbl: { fontSize: 12, fontWeight: '700', color: COLORS.muted },
  chkAmt: { fontSize: 26, fontWeight: '900', color: COLORS.ink, marginTop: 4 },
  taxMetaRow: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.surfaceAlt,
    gap: 2,
  },
  taxMetaTxt: { fontSize: 11.5, fontWeight: '700', color: COLORS.inkSecondary },
  idCard: {
    marginTop: 12,
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  idCardTitle: { fontSize: 12, fontWeight: '800', color: COLORS.muted, textTransform: 'uppercase' },
  idNumTxt: { fontSize: 13.5, fontWeight: '800', color: COLORS.ink, marginTop: 4 },
  idThumb: {
    width: 104,
    height: 68,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceAlt,
  },
  idThumbLbl: { fontSize: 10.5, fontWeight: '700', color: COLORS.muted, textAlign: 'center', marginTop: 3 },
  coGuestsTxt: { fontSize: 12, fontWeight: '700', color: COLORS.inkSecondary, marginTop: 8 },
  zoomOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  zoomClose: {
    position: 'absolute',
    top: 48,
    right: 20,
    zIndex: 10,
    padding: 8,
  },
  zoomImg: { width: '100%', height: '75%' },
});
