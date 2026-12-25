import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Modal,
  Alert,
  TextInput,
  RefreshControl,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { api, fetchOpenStays } from '../../config/api';
import { useAuth } from '../../context/AuthContext';
import { COLORS, SHADOWS, fmtINR, fmtDate, hapticTap } from '../../theme/tokens';
import { ScreenHeader, StatusPill, PrimaryButton, InputField, EmptyState } from '../../components/UI';

export default function RestaurantPosScreen() {
  const navigation = useNavigation();
  const { activeHostel, hostelQueryParam, isAdmin } = useAuth();

  const [tab, setTab] = useState('pos'); // pos | orders | manage
  const [menu, setMenu] = useState([]);
  const [orders, setOrders] = useState([]);
  const [activeStays, setActiveStays] = useState([]);
  const [category, setCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState({});
  const [refreshing, setRefreshing] = useState(false);

  // Settle / New Order Modal
  const [settleModal, setSettleModal] = useState(false);
  const [editingOrder, setEditingOrder] = useState(null); // non-null if settling existing Pending order
  const [orderType, setOrderType] = useState('Dine-In');
  const [tableNo, setTableNo] = useState('T1');
  const [selectedStayId, setSelectedStayId] = useState('');
  const [payMethod, setPayMethod] = useState('Cash'); // Cash | UPI | Card | Room Folio | Pending
  const [discount, setDiscount] = useState('0');
  const [taxPct, setTaxPct] = useState(String(activeHostel?.restaurantGstRate ?? 5));

  // New Menu Item Modal
  const [menuModal, setMenuModal] = useState(false);
  const [itemName, setItemName] = useState('');
  const [itemCat, setItemCat] = useState('Main Course');
  const [itemPrice, setItemPrice] = useState('');
  const [itemVeg, setItemVeg] = useState(true);
  const [busy, setBusy] = useState(false);

  const loadPos = useCallback(async () => {
    const q = hostelQueryParam ? `?hostel=${hostelQueryParam}` : '';
    try {
      const [mRes, oRes, openStays] = await Promise.all([
        api.get(`/api/restaurant/menu${q}`),
        api.get(`/api/restaurant/orders${q}`),
        fetchOpenStays(hostelQueryParam, { lite: true }),
      ]);
      setMenu(Array.isArray(mRes.data?.data) ? mRes.data.data : []);
      setOrders(Array.isArray(oRes.data?.data) ? oRes.data.data : []);
      setActiveStays(Array.isArray(openStays) ? openStays : []);
    } catch (_) {}
  }, [hostelQueryParam]);

  useFocusEffect(
    useCallback(() => {
      loadPos();
    }, [loadPos])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadPos();
    setRefreshing(false);
  };

  const categories = useMemo(() => {
    const set = new Set(menu.map((m) => m.category || 'General'));
    return ['All', ...Array.from(set)];
  }, [menu]);

  const filteredMenu = useMemo(() => {
    return menu.filter((m) => {
      if (tab === 'pos' && m.isAvailable === false) return false;
      if (category !== 'All' && (m.category || 'General') !== category) return false;
      if (search.trim() && !String(m.name || '').toLowerCase().includes(search.trim().toLowerCase())) {
        return false;
      }
      return true;
    });
  }, [menu, tab, category, search]);

  const cartItems = useMemo(
    () =>
      Object.entries(cart)
        .filter(([, q]) => q > 0)
        .map(([id, quantity]) => {
          const item = menu.find((m) => m._id === id);
          return item ? { ...item, quantity } : null;
        })
        .filter(Boolean),
    [cart, menu]
  );

  const cartSubtotal = useMemo(
    () => cartItems.reduce((sum, it) => sum + (Number(it.price) || 0) * it.quantity, 0),
    [cartItems]
  );

  const activeSubtotal = editingOrder ? Number(editingOrder.subtotal) || 0 : cartSubtotal;
  const cleanDisc = Math.min(activeSubtotal, Math.max(0, Number(discount) || 0));
  const taxable = Math.max(0, activeSubtotal - cleanDisc);
  const pct = Math.max(0, Number(taxPct) || 0);
  const taxAmt = pct > 0 ? Math.round(taxable * (pct / 100) * 100) / 100 : 0;
  const finalBill = Math.round(taxable + taxAmt);

  const updateQty = (id, delta) => {
    hapticTap();
    setCart((prev) => {
      const next = Math.max(0, (prev[id] || 0) + delta);
      if (next === 0) {
        const clone = { ...prev };
        delete clone[id];
        return clone;
      }
      return { ...prev, [id]: next };
    });
  };

  const handleConfirmOrder = async () => {
    const hId = hostelQueryParam || activeHostel?._id;
    if (!hId) return;

    if (payMethod === 'Room Folio' && !selectedStayId) {
      Alert.alert('Select Room', 'Choose an in-house room stay to post to Room Folio.');
      return;
    }

    setBusy(true);
    try {
      if (editingOrder) {
        if (payMethod === 'Pending') {
          Alert.alert('Select Payment', 'Pick Cash, UPI, Card, or Room Folio to settle this pending bill.');
          setBusy(false);
          return;
        }
        await api.put(`/api/restaurant/orders/${editingOrder._id}/settle`, {
          paymentMethod: payMethod,
          discount: cleanDisc,
          taxPercent: pct,
          stayId: payMethod === 'Room Folio' ? selectedStayId : undefined,
        });
      } else {
        if (cartItems.length === 0) return;
        const isPending = payMethod === 'Pending';
        const selectedStayObj = activeStays.find((s) => String(s._id) === String(selectedStayId));
        await api.post('/api/restaurant/orders', {
          hostel: hId,
          orderType,
          tableOrRoom:
            orderType === 'Dine-In'
              ? tableNo.trim()
              : selectedStayObj?.room?.roomNumber
              ? `Room ${selectedStayObj.room.roomNumber}`
              : '',
          stayId:
            payMethod === 'Room Folio' || orderType === 'Room Service'
              ? selectedStayId || undefined
              : undefined,
          guestName: selectedStayObj?.guest?.fullName || undefined,
          guestPhone: selectedStayObj?.guest?.mobileNumber || undefined,
          items: cartItems.map((it) => ({
            menuItem: it._id,
            name: it.name,
            price: it.price,
            quantity: it.quantity,
          })),
          discount: cleanDisc,
          taxPercent: pct,
          paymentStatus: isPending ? 'Pending' : payMethod === 'Room Folio' ? 'Charged to Room' : 'Paid',
          paymentMethod: isPending ? 'Cash' : payMethod,
        });
        setCart({});
      }

      hapticTap('success');
      setEditingOrder(null);
      setSettleModal(false);
      setDiscount('0');
      await loadPos();
      Alert.alert('Success', editingOrder ? 'Order settled!' : 'Order created cleanly!');
    } catch (err) {
      Alert.alert('Order Failed', err?.response?.data?.message || err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleCancelOrder = (order) => {
    Alert.alert('Cancel Order?', `Cancel bill ${order.orderNumber}?`, [
      { text: 'No', style: 'cancel' },
      {
        text: 'Cancel Order',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.put(`/api/restaurant/orders/${order._id}/cancel`, { reason: 'Cancelled via Mobile POS' });
            hapticTap('success');
            await loadPos();
          } catch (err) {
            Alert.alert('Error', err?.response?.data?.message || err.message);
          }
        },
      },
    ]);
  };

  const handleToggleItemAvailability = async (item) => {
    try {
      await api.put(`/api/restaurant/menu/${item._id}`, { isAvailable: item.isAvailable === false });
      hapticTap();
      await loadPos();
    } catch (_) {}
  };

  const handleCreateMenuItem = async () => {
    const hId = hostelQueryParam || activeHostel?._id;
    const price = Number(itemPrice) || 0;
    if (!hId || !itemName.trim() || price <= 0) {
      Alert.alert('Required', 'Enter item name and price.');
      return;
    }
    setBusy(true);
    try {
      await api.post('/api/restaurant/menu', {
        hostel: hId,
        name: itemName.trim(),
        category: itemCat.trim() || 'Main Course',
        price,
        isVeg: itemVeg,
      });
      hapticTap('success');
      setMenuModal(false);
      setItemName('');
      setItemPrice('');
      await loadPos();
    } catch (err) {
      Alert.alert('Error', err?.response?.data?.message || err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScreenHeader
        title="Restaurant & IRD POS"
        subtitle={`${menu.filter((m) => m.isAvailable !== false).length} items • ${orders.filter((o) => o.paymentStatus === 'Pending').length} open KOT`}
        onBack={() => navigation.goBack()}
        rightAction={
          isAdmin ? (
            <TouchableOpacity onPress={() => setMenuModal(true)} style={styles.hdrBtn}>
              <Ionicons name="add" size={15} color="#FFF" />
              <Text style={styles.hdrBtnTxt}>Item</Text>
            </TouchableOpacity>
          ) : undefined
        }
      />

      <View style={styles.tabWrap}>
        <View style={styles.tabBar}>
          {[
            { id: 'pos', label: 'New Order' },
            { id: 'orders', label: `Orders (${orders.length})` },
            { id: 'manage', label: 'Menu Items' },
          ].map((t) => (
            <TouchableOpacity
              key={t.id}
              onPress={() => setTab(t.id)}
              style={[styles.tabBtn, tab === t.id && styles.tabBtnActive]}
            >
              <Text style={[styles.tabTxt, tab === t.id && { color: '#FFF' }]}>{t.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {tab !== 'orders' ? (
        <>
          <View style={styles.searchStrip}>
            <View style={styles.searchBox}>
              <Ionicons name="search-outline" size={16} color={COLORS.muted} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search dish name..."
                placeholderTextColor={COLORS.mutedLight}
                style={styles.searchInput}
              />
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7, marginTop: 8 }}>
              {categories.map((c) => (
                <TouchableOpacity
                  key={c}
                  onPress={() => setCategory(c)}
                  style={[styles.catPill, category === c && styles.catPillActive]}
                >
                  <Text style={[styles.catTxt, category === c && { color: '#FFF' }]}>{c}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>

          <ScrollView
            contentContainerStyle={{ padding: 14, paddingBottom: 120 }}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          >
            {filteredMenu.length === 0 ? (
              <EmptyState icon="restaurant-outline" title="No menu items" subtitle="Add dishes using + Item above." />
            ) : (
              filteredMenu.map((m) => {
                const qty = cart[m._id] || 0;
                return (
                  <View key={m._id} style={[styles.menuCard, SHADOWS.card]}>
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <View style={[styles.vegDot, { borderColor: m.isVeg === false ? COLORS.rose : COLORS.emerald }]}>
                          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: m.isVeg === false ? COLORS.rose : COLORS.emerald }} />
                        </View>
                        <Text style={styles.menuName}>{m.name}</Text>
                      </View>
                      <Text style={styles.menuCat}>{m.category || 'Food'} • {fmtINR(m.price)}</Text>
                    </View>

                    {tab === 'manage' ? (
                      <TouchableOpacity
                        onPress={() => handleToggleItemAvailability(m)}
                        style={[styles.availBtn, m.isAvailable === false && { backgroundColor: COLORS.roseBg }]}
                      >
                        <Text style={[styles.availTxt, m.isAvailable === false && { color: COLORS.rose }]}>
                          {m.isAvailable === false ? 'Out of Stock' : 'In Stock'}
                        </Text>
                      </TouchableOpacity>
                    ) : qty === 0 ? (
                      <TouchableOpacity onPress={() => updateQty(m._id, 1)} style={styles.addBtn}>
                        <Text style={styles.addBtnTxt}>+ ADD</Text>
                      </TouchableOpacity>
                    ) : (
                      <View style={styles.qtyBox}>
                        <TouchableOpacity onPress={() => updateQty(m._id, -1)} style={styles.qtyStep}>
                          <Ionicons name="remove" size={16} color="#FFF" />
                        </TouchableOpacity>
                        <Text style={styles.qtyVal}>{qty}</Text>
                        <TouchableOpacity onPress={() => updateQty(m._id, 1)} style={styles.qtyStep}>
                          <Ionicons name="add" size={16} color="#FFF" />
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                );
              })
            )}
          </ScrollView>

          {tab === 'pos' && cartItems.length > 0 && (
            <TouchableOpacity
              onPress={() => {
                hapticTap();
                setEditingOrder(null);
                setPayMethod('Cash');
                setSettleModal(true);
              }}
              activeOpacity={0.9}
              style={[styles.cartBar, SHADOWS.floating]}
            >
              <View>
                <Text style={styles.cartCount}>
                  {cartItems.reduce((s, i) => s + i.quantity, 0)} Item(s) • Subtotal {fmtINR(cartSubtotal)}
                </Text>
                <Text style={styles.cartAmt}>Total ~ {fmtINR(finalBill)}</Text>
              </View>
              <View style={styles.cartAction}>
                <Text style={styles.cartActionTxt}>KOT / Settle</Text>
                <Ionicons name="arrow-forward" size={16} color={COLORS.primary} />
              </View>
            </TouchableOpacity>
          )}
        </>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        >
          {orders.slice(0, 50).map((o) => (
            <View key={o._id} style={[styles.orderCard, SHADOWS.card]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
                <StatusPill label={`${o.orderNumber || o.orderType}${o.tableNumber ? ` • ${o.tableNumber}` : ''}`} tone="indigo" />
                <StatusPill
                  label={o.paymentStatus || 'Paid'}
                  tone={o.paymentStatus === 'Paid' ? 'emerald' : o.paymentStatus === 'Pending' ? 'amber' : 'blue'}
                />
              </View>
              <Text style={styles.orderItems}>
                {(o.items || []).map((i) => `${i.name} x${i.quantity}`).join(', ')}
              </Text>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
                <Text style={styles.orderMeta}>{o.paymentMethod} • {fmtDate(o.createdAt, true)}</Text>
                <Text style={styles.orderTot}>{fmtINR(o.totalAmount)}</Text>
              </View>
              {o.paymentStatus === 'Pending' && (
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                  <TouchableOpacity
                    onPress={() => {
                      setEditingOrder(o);
                      setPayMethod('Cash');
                      setDiscount(String(o.discount || 0));
                      setTaxPct(String(o.taxPercent ?? 5));
                      setSettleModal(true);
                    }}
                    style={styles.settleBtn}
                  >
                    <Text style={styles.settleTxt}>Settle / Post to Room</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => handleCancelOrder(o)} style={styles.cancelOrdBtn}>
                    <Text style={styles.cancelOrdTxt}>Cancel</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          ))}
        </ScrollView>
      )}

      {/* Settle / KOT Modal */}
      <Modal visible={settleModal} transparent animationType="slide" onRequestClose={() => setSettleModal(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalOverlay}>
          <ScrollView style={styles.modalSheet} contentContainerStyle={{ paddingBottom: 34 }} keyboardShouldPersistTaps="handled">
            <View style={styles.modalHead}>
              <Text style={styles.modalTitle}>
                {editingOrder ? `Settle ${editingOrder.orderNumber}` : 'Order Billing & KOT'}
              </Text>
              <TouchableOpacity onPress={() => setSettleModal(false)}>
                <Ionicons name="close" size={22} color={COLORS.ink} />
              </TouchableOpacity>
            </View>

            {!editingOrder && (
              <>
                <Text style={styles.miniLbl}>Order Type</Text>
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                  {['Dine-In', 'Room Service', 'Takeaway'].map((ot) => (
                    <TouchableOpacity key={ot} onPress={() => setOrderType(ot)} style={[styles.catPill, orderType === ot && styles.catPillActive]}>
                      <Text style={[styles.catTxt, orderType === ot && { color: '#FFF' }]}>{ot}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                {orderType === 'Dine-In' && (
                  <InputField label="Table Number" value={tableNo} onChangeText={setTableNo} placeholder="T1" />
                )}
              </>
            )}

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <InputField label="Discount (₹)" value={discount} onChangeText={setDiscount} keyboardType="numeric" style={{ flex: 1 }} />
              <InputField label="GST (%)" value={taxPct} onChangeText={setTaxPct} keyboardType="numeric" style={{ flex: 1 }} />
            </View>

            <View style={styles.billBox}>
              <Text style={{ fontSize: 12, color: COLORS.muted, fontWeight: '700' }}>
                Subtotal: {fmtINR(activeSubtotal)}  •  Tax: {fmtINR(taxAmt)}
              </Text>
              <Text style={{ fontSize: 20, fontWeight: '900', color: COLORS.ink, marginTop: 2 }}>
                Payable: {fmtINR(finalBill)}
              </Text>
            </View>

            <Text style={styles.miniLbl}>Settlement Method</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
              {[...(editingOrder ? [] : ['Pending']), 'Cash', 'UPI', 'Card', 'Room Folio'].map((pm) => (
                <TouchableOpacity key={pm} onPress={() => setPayMethod(pm)} style={[styles.catPill, payMethod === pm && styles.catPillActive]}>
                  <Text style={[styles.catTxt, payMethod === pm && { color: '#FFF' }]}>
                    {pm === 'Pending' ? 'Hold (Open KOT)' : pm}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {(payMethod === 'Room Folio' || (!editingOrder && orderType === 'Room Service')) && (
              <>
                <Text style={styles.miniLbl}>Select In-House Room</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
                  {activeStays.map((s) => (
                    <TouchableOpacity key={s._id} onPress={() => setSelectedStayId(s._id)} style={[styles.catPill, selectedStayId === s._id && styles.catPillActive]}>
                      <Text style={[styles.catTxt, selectedStayId === s._id && { color: '#FFF' }]}>
                        Rm {s.room?.roomNumber} ({s.guest?.fullName?.split(' ')[0]})
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </>
            )}

            <PrimaryButton
              title={payMethod === 'Pending' ? `Save Open KOT (${fmtINR(finalBill)})` : `Settle ${fmtINR(finalBill)} (${payMethod})`}
              variant={payMethod === 'Pending' ? 'indigo' : 'emerald'}
              loading={busy}
              onPress={handleConfirmOrder}
            />
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* Add Menu Item Modal */}
      <Modal visible={menuModal} transparent animationType="slide" onRequestClose={() => setMenuModal(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>Add Restaurant Dish</Text>
            <InputField label="Item Name *" value={itemName} onChangeText={setItemName} placeholder="e.g. Paneer Butter Masala" />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <InputField label="Category" value={itemCat} onChangeText={setItemCat} style={{ flex: 1 }} />
              <InputField label="Price (₹) *" value={itemPrice} onChangeText={setItemPrice} keyboardType="numeric" style={{ flex: 1 }} />
            </View>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
              <TouchableOpacity onPress={() => setItemVeg(true)} style={[styles.catPill, itemVeg && { backgroundColor: COLORS.emerald }]}>
                <Text style={[styles.catTxt, itemVeg && { color: '#FFF' }]}>Veg</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setItemVeg(false)} style={[styles.catPill, !itemVeg && { backgroundColor: COLORS.rose }]}>
                <Text style={[styles.catTxt, !itemVeg && { color: '#FFF' }]}>Non-Veg</Text>
              </TouchableOpacity>
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <PrimaryButton title="Cancel" variant="outline" onPress={() => setMenuModal(false)} style={{ flex: 1 }} />
              <PrimaryButton title="Add Item" variant="indigo" loading={busy} onPress={handleCreateMenuItem} style={{ flex: 1 }} />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  hdrBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: COLORS.primary, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 99 },
  hdrBtnTxt: { color: '#FFF', fontSize: 12, fontWeight: '800' },
  tabWrap: { backgroundColor: COLORS.surface, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  tabBar: { flexDirection: 'row', backgroundColor: COLORS.surfaceAlt, borderRadius: 12, padding: 4 },
  tabBtn: { flex: 1, paddingVertical: 8, borderRadius: 9, alignItems: 'center' },
  tabBtnActive: { backgroundColor: COLORS.primary },
  tabTxt: { fontSize: 12, fontWeight: '800', color: COLORS.muted },
  searchStrip: { backgroundColor: COLORS.surface, paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: COLORS.surfaceAlt, borderRadius: 10, paddingHorizontal: 10, height: 38 },
  searchInput: { flex: 1, fontSize: 13, fontWeight: '600', color: COLORS.ink },
  catPill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 99, backgroundColor: COLORS.surfaceAlt },
  catPillActive: { backgroundColor: COLORS.primary },
  catTxt: { fontSize: 12, fontWeight: '700', color: COLORS.ink },
  menuCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: COLORS.surface, borderRadius: 14, padding: 13, borderWidth: 1, borderColor: COLORS.border, marginBottom: 8 },
  vegDot: { width: 14, height: 14, borderWidth: 1.5, borderRadius: 3, alignItems: 'center', justifyContent: 'center' },
  menuName: { fontSize: 14, fontWeight: '800', color: COLORS.ink },
  menuCat: { fontSize: 12, fontWeight: '700', color: COLORS.muted, marginTop: 3 },
  addBtn: { borderWidth: 1.2, borderColor: COLORS.primary, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 7 },
  addBtnTxt: { fontSize: 12, fontWeight: '900', color: COLORS.primary },
  availBtn: { backgroundColor: COLORS.emeraldBg, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  availTxt: { fontSize: 11.5, fontWeight: '800', color: COLORS.emerald },
  qtyBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.primary, borderRadius: 10, paddingHorizontal: 4, paddingVertical: 3, gap: 8 },
  qtyStep: { padding: 5 },
  qtyVal: { color: '#FFF', fontSize: 13, fontWeight: '900', minWidth: 16, textAlign: 'center' },
  cartBar: { position: 'absolute', bottom: 18, left: 16, right: 16, backgroundColor: COLORS.primary, borderRadius: 18, padding: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cartCount: { color: '#CBD5E1', fontSize: 11, fontWeight: '700' },
  cartAmt: { color: '#FFF', fontSize: 18, fontWeight: '900' },
  cartAction: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#FFF', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12 },
  cartActionTxt: { color: COLORS.primary, fontSize: 12.5, fontWeight: '900' },
  orderCard: { backgroundColor: COLORS.surface, borderRadius: 14, padding: 13, borderWidth: 1, borderColor: COLORS.border, marginBottom: 9 },
  orderItems: { fontSize: 13.5, fontWeight: '800', color: COLORS.ink },
  orderMeta: { fontSize: 11.5, color: COLORS.muted },
  orderTot: { fontSize: 14, fontWeight: '900', color: COLORS.ink },
  settleBtn: { flex: 1, backgroundColor: COLORS.emerald, borderRadius: 10, paddingVertical: 9, alignItems: 'center' },
  settleTxt: { color: '#FFF', fontSize: 12, fontWeight: '800' },
  cancelOrdBtn: { backgroundColor: COLORS.roseBg, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9, alignItems: 'center' },
  cancelOrdTxt: { color: COLORS.rose, fontSize: 12, fontWeight: '800' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.52)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: COLORS.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '88%' },
  modalHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  modalTitle: { fontSize: 17, fontWeight: '900', color: COLORS.ink },
  miniLbl: { fontSize: 11, fontWeight: '700', color: COLORS.muted, textTransform: 'uppercase', marginBottom: 6 },
  billBox: { backgroundColor: COLORS.surfaceAlt, borderRadius: 12, padding: 12, marginBottom: 12 },
});
