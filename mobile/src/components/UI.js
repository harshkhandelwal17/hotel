import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  Modal,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SHADOWS, hapticTap } from '../theme/tokens';

export function ScreenHeader({
  title,
  subtitle,
  rightAction,
  onBack,
  propertyBadge,
  onPropertyPress,
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: Math.max(insets.top, 10) + 6 }]}>
      <View style={styles.headerRow}>
        <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, gap: 10 }}>
          {onBack && (
            <TouchableOpacity
              onPress={() => {
                hapticTap();
                onBack();
              }}
              style={styles.backBtn}
              activeOpacity={0.75}
            >
              <Ionicons name="arrow-back" size={20} color={COLORS.ink} />
            </TouchableOpacity>
          )}
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {title}
            </Text>
            {!!subtitle && (
              <Text style={styles.headerSubtitle} numberOfLines={1}>
                {subtitle}
              </Text>
            )}
          </View>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {propertyBadge && (
            <TouchableOpacity
              onPress={() => {
                hapticTap();
                onPropertyPress?.();
              }}
              style={styles.propChip}
              activeOpacity={0.75}
            >
              <Ionicons name="business-outline" size={13} color={COLORS.accent} />
              <Text style={styles.propChipText} numberOfLines={1}>
                {propertyBadge}
              </Text>
              {onPropertyPress && (
                <Ionicons name="chevron-down" size={12} color={COLORS.muted} />
              )}
            </TouchableOpacity>
          )}
          {rightAction}
        </View>
      </View>
    </View>
  );
}

export function KpiCard({ label, value, hint, icon, tone = 'default', onPress }) {
  const toneColors = {
    default: { bg: COLORS.surface, iconBg: COLORS.surfaceAlt, icon: COLORS.ink, val: COLORS.ink },
    emerald: { bg: COLORS.surface, iconBg: COLORS.emeraldBg, icon: COLORS.emerald, val: COLORS.emerald },
    amber: { bg: COLORS.surface, iconBg: COLORS.amberBg, icon: COLORS.amber, val: COLORS.amber },
    rose: { bg: COLORS.surface, iconBg: COLORS.roseBg, icon: COLORS.rose, val: COLORS.rose },
    indigo: { bg: COLORS.surface, iconBg: COLORS.accentSoft, icon: COLORS.accent, val: COLORS.accent },
  }[tone] || { bg: COLORS.surface, iconBg: COLORS.surfaceAlt, icon: COLORS.ink, val: COLORS.ink };

  const Wrapper = onPress ? TouchableOpacity : View;
  return (
    <Wrapper
      onPress={onPress ? () => { hapticTap(); onPress(); } : undefined}
      activeOpacity={0.8}
      style={[styles.kpiCard, SHADOWS.card]}
    >
      <View style={styles.kpiTop}>
        <Text style={styles.kpiLabel} numberOfLines={1}>
          {label}
        </Text>
        <View style={[styles.kpiIconWrap, { backgroundColor: toneColors.iconBg }]}>
          <Ionicons name={icon} size={15} color={toneColors.icon} />
        </View>
      </View>
      <Text style={[styles.kpiValue, { color: toneColors.val }]} numberOfLines={1}>
        {value}
      </Text>
      {!!hint && (
        <Text style={styles.kpiHint} numberOfLines={1}>
          {hint}
        </Text>
      )}
    </Wrapper>
  );
}

export function StatusPill({ label, tone = 'slate' }) {
  const map = {
    emerald: { bg: COLORS.emeraldBg, border: COLORS.emeraldBorder, text: COLORS.emerald },
    amber: { bg: COLORS.amberBg, border: COLORS.amberBorder, text: COLORS.amber },
    rose: { bg: COLORS.roseBg, border: COLORS.roseBorder, text: COLORS.rose },
    blue: { bg: COLORS.blueBg, border: COLORS.blueBorder, text: COLORS.blue },
    indigo: { bg: COLORS.accentSoft, border: '#C7D2FE', text: COLORS.accent },
    slate: { bg: COLORS.surfaceAlt, border: COLORS.border, text: COLORS.inkSecondary },
  }[tone] || { bg: COLORS.surfaceAlt, border: COLORS.border, text: COLORS.inkSecondary };

  return (
    <View style={[styles.pill, { backgroundColor: map.bg, borderColor: map.border }]}>
      <Text style={[styles.pillText, { color: map.text }]}>{label}</Text>
    </View>
  );
}

export function PrimaryButton({
  title,
  onPress,
  loading = false,
  disabled = false,
  icon,
  variant = 'primary',
  style,
}) {
  const bg =
    variant === 'emerald'
      ? COLORS.emerald
      : variant === 'rose'
      ? COLORS.rose
      : variant === 'indigo'
      ? COLORS.accent
      : variant === 'outline'
      ? COLORS.surface
      : COLORS.primary;
  const fg = variant === 'outline' ? COLORS.ink : COLORS.white;

  return (
    <TouchableOpacity
      onPress={() => {
        if (!loading && !disabled) {
          hapticTap();
          onPress?.();
        }
      }}
      disabled={disabled || loading}
      activeOpacity={0.82}
      style={[
        styles.primaryBtn,
        {
          backgroundColor: bg,
          borderColor: variant === 'outline' ? COLORS.borderDark : bg,
          borderWidth: variant === 'outline' ? 1 : 0,
          opacity: disabled ? 0.55 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={17} color={fg} />}
          <Text style={[styles.primaryBtnText, { color: fg }]}>{title}</Text>
        </>
      )}
    </TouchableOpacity>
  );
}

export function InputField({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType = 'default',
  secureTextEntry = false,
  multiline = false,
  autoCapitalize = 'sentences',
  rightElement,
  editable = true,
  dark = false,
  style,
}) {
  return (
    <View style={[{ marginBottom: 12 }, style]}>
      {!!label && (
        <Text style={[styles.inputLabel, dark && { color: '#CBD5E1' }]}>{label}</Text>
      )}
      <View
        style={[
          styles.inputBox,
          dark && { backgroundColor: '#1E293B', borderColor: '#334155' },
          multiline && { minHeight: 78, alignItems: 'flex-start', paddingVertical: 10 },
          !editable && { backgroundColor: COLORS.surfaceAlt },
        ]}
      >
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={dark ? '#64748B' : COLORS.mutedLight}
          keyboardType={keyboardType}
          secureTextEntry={secureTextEntry}
          multiline={multiline}
          autoCapitalize={autoCapitalize}
          editable={editable}
          style={[styles.input, dark && { color: '#FFFFFF' }, multiline && { textAlignVertical: 'top' }]}
        />
        {rightElement}
      </View>
    </View>
  );
}

export function SectionTitle({ title, actionLabel, onAction }) {
  return (
    <View style={styles.sectionRow}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {!!actionLabel && (
        <TouchableOpacity onPress={onAction} activeOpacity={0.7}>
          <Text style={styles.sectionAction}>{actionLabel}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

export function EmptyState({ icon = 'albums-outline', title, subtitle }) {
  return (
    <View style={styles.emptyWrap}>
      <View style={styles.emptyIcon}>
        <Ionicons name={icon} size={28} color={COLORS.muted} />
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      {!!subtitle && <Text style={styles.emptySub}>{subtitle}</Text>}
    </View>
  );
}

export function PropertyPickerModal({
  visible,
  onClose,
  hostels = [],
  selectedId,
  onSelect,
  allowAll = true,
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalSheet}>
          <View style={styles.modalHead}>
            <Text style={styles.modalTitle}>Select Property</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeIcon}>
              <Ionicons name="close" size={20} color={COLORS.ink} />
            </TouchableOpacity>
          </View>
          <ScrollView style={{ maxHeight: 380 }}>
            {allowAll && (
              <TouchableOpacity
                onPress={() => {
                  hapticTap();
                  onSelect('ALL');
                  onClose();
                }}
                style={[
                  styles.propOption,
                  selectedId === 'ALL' && styles.propOptionActive,
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.propOptionTitle}>All Properties</Text>
                  <Text style={styles.propOptionSub}>Consolidated view across {hostels.length} properties</Text>
                </View>
                {selectedId === 'ALL' && (
                  <Ionicons name="checkmark-circle" size={20} color={COLORS.accent} />
                )}
              </TouchableOpacity>
            )}
            {hostels.map((h) => {
              const active = selectedId === h._id;
              return (
                <TouchableOpacity
                  key={h._id}
                  onPress={() => {
                    hapticTap();
                    onSelect(h._id);
                    onClose();
                  }}
                  style={[styles.propOption, active && styles.propOptionActive]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.propOptionTitle}>{h.name}</Text>
                    <Text style={styles.propOptionSub} numberOfLines={1}>
                      {h.city || h.address || 'Active Property'}
                    </Text>
                  </View>
                  {active && (
                    <Ionicons name="checkmark-circle" size={20} color={COLORS.accent} />
                  )}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  header: {
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.ink,
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.muted,
    marginTop: 1,
  },
  propChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.accentSoft,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 99,
    maxWidth: 155,
  },
  propChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.accent,
  },
  kpiCard: {
    flex: 1,
    minWidth: '47%',
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  kpiTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  kpiLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    flex: 1,
  },
  kpiIconWrap: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kpiValue: {
    fontSize: 21,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  kpiHint: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.muted,
    marginTop: 4,
  },
  pill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 99,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  pillText: {
    fontSize: 10,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  primaryBtn: {
    height: 48,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '800',
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.inkSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 6,
  },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderDark,
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 46,
  },
  input: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.ink,
    paddingVertical: 8,
  },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 18,
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.ink,
    letterSpacing: -0.2,
  },
  sectionAction: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accent,
  },
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 38,
    paddingHorizontal: 20,
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.ink,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 12,
    color: COLORS.muted,
    textAlign: 'center',
    marginTop: 4,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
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
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.ink,
  },
  closeIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  propOption: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 8,
  },
  propOptionActive: {
    backgroundColor: COLORS.accentSoft,
    borderColor: '#C7D2FE',
  },
  propOptionTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.ink,
  },
  propOptionSub: {
    fontSize: 12,
    color: COLORS.muted,
    marginTop: 2,
  },
});
