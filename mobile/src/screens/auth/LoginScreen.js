import React, { useState, useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Modal,
  Alert,
  Linking,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../context/AuthContext';
import { DEFAULT_API_URL, getApiBaseUrl, setApiBaseUrl } from '../../config/api';
import { COLORS, SHADOWS, hapticTap } from '../../theme/tokens';
import { InputField, PrimaryButton } from '../../components/UI';

export default function LoginScreen() {
  const insets = useSafeAreaInsets();
  const { login } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [serverModal, setServerModal] = useState(false);
  const [serverUrl, setServerUrl] = useState(DEFAULT_API_URL);

  useEffect(() => {
    setServerUrl(getApiBaseUrl());
  }, []);

  const handleLogin = async () => {
    setErrorMsg('');
    if (!email.trim() || !password) {
      setErrorMsg('Please enter your email and password.');
      hapticTap('error');
      return;
    }
    setLoading(true);
    try {
      await login(email.trim(), password);
      hapticTap('success');
    } catch (err) {
      hapticTap('error');
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        'Unable to connect to server. Please check network or server URL.';
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveServer = async () => {
    try {
      const saved = await setApiBaseUrl(serverUrl);
      setServerUrl(saved);
      setServerModal(false);
      hapticTap('success');
      Alert.alert('Server Updated', `Connected API base set to:\n${saved}`);
    } catch (err) {
      Alert.alert('Invalid URL', err.message);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <StatusBar style="light" />
      <LinearGradient
        colors={['#0F172A', '#1E293B', '#312E81']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.hero, { paddingTop: Math.max(insets.top, 20) + 18 }]}
      >
        <View style={styles.brandBadge}>
          <Image source={require('../../../assets/icon.png')} style={styles.logo} resizeMode="contain" />
          <View>
            <Text style={styles.brandTitle}>NXHotel PMS</Text>
            <Text style={styles.brandTag}>Front Desk & Owner Mobile Suite</Text>
          </View>
        </View>
        <Text style={styles.heroHeadline}>Run Your Hotel From Anywhere</Text>
        <Text style={styles.heroSub}>
          Fast walk-in check-in, AI ID scan, live room tape chart, POS billing & owner P&L in one app.
        </Text>
      </LinearGradient>

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={styles.formScroll}
          keyboardShouldPersistTaps="handled"
        >
          <View style={[styles.card, SHADOWS.card]}>
            <Text style={styles.cardTitle}>Staff / Owner Sign In</Text>
            <Text style={styles.cardSub}>
              Sign in with your Receptionist or Hotel Admin account
            </Text>

            {!!errorMsg && (
              <View style={styles.errBanner}>
                <Ionicons name="alert-circle" size={18} color={COLORS.rose} />
                <Text style={styles.errText}>{errorMsg}</Text>
              </View>
            )}

            <InputField
              label="Email Address"
              value={email}
              onChangeText={setEmail}
              placeholder="manager@yourhotel.com"
              keyboardType="email-address"
              autoCapitalize="none"
            />

            <InputField
              label="Password"
              value={password}
              onChangeText={setPassword}
              placeholder="Enter password"
              secureTextEntry={!showPass}
              autoCapitalize="none"
              rightElement={
                <TouchableOpacity onPress={() => setShowPass((v) => !v)} style={{ padding: 6 }}>
                  <Ionicons
                    name={showPass ? 'eye-off-outline' : 'eye-outline'}
                    size={19}
                    color={COLORS.muted}
                  />
                </TouchableOpacity>
              }
            />

            <PrimaryButton
              title="Sign In to Property"
              icon="log-in-outline"
              onPress={handleLogin}
              loading={loading}
              style={{ marginTop: 6 }}
            />

            <TouchableOpacity
              onPress={() => {
                setServerUrl(getApiBaseUrl());
                setServerModal(true);
              }}
              style={styles.serverBtn}
              activeOpacity={0.7}
            >
              <Ionicons name="server-outline" size={14} color={COLORS.muted} />
              <Text style={styles.serverBtnText} numberOfLines={1}>
                Server: {getApiBaseUrl().replace(/^https?:\/\//, '')}
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.roleNote}>
            <Ionicons name="shield-checkmark-outline" size={16} color={COLORS.emerald} />
            <Text style={styles.roleNoteText}>
              Encrypted JWT session • Role-based Receptionist & Hotel Admin workspaces
            </Text>
          </View>

          <TouchableOpacity
            onPress={() => Linking.openURL(`${DEFAULT_API_URL.replace(/\/+$/, '')}/privacy-policy`)}
            style={{ alignSelf: 'center', marginTop: 10, paddingVertical: 6 }}
            activeOpacity={0.7}
          >
            <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.accent, textDecorationLine: 'underline' }}>
              Privacy Policy & Data Safety
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal visible={serverModal} transparent animationType="fade" onRequestClose={() => setServerModal(false)}>
        <View style={styles.modalBg}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Backend Server URL</Text>
            <Text style={styles.modalSub}>
              Use production cloud URL or your local dev IP for testing.
            </Text>
            <InputField
              label="API Base URL"
              value={serverUrl}
              onChangeText={setServerUrl}
              placeholder="https://nxhotel.nexisparkx.com"
              autoCapitalize="none"
              keyboardType="url"
            />
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
              <TouchableOpacity
                onPress={() => setServerUrl(DEFAULT_API_URL)}
                style={styles.presetChip}
              >
                <Text style={styles.presetText}>Production</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setServerUrl('http://127.0.0.1:5001')}
                style={styles.presetChip}
              >
                <Text style={styles.presetText}>Local 5001</Text>
              </TouchableOpacity>
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <PrimaryButton
                title="Cancel"
                variant="outline"
                onPress={() => setServerModal(false)}
                style={{ flex: 1 }}
              />
              <PrimaryButton
                title="Save URL"
                variant="indigo"
                onPress={handleSaveServer}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    paddingHorizontal: 22,
    paddingBottom: 34,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
  },
  brandBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  logo: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
  },
  brandTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: -0.3,
  },
  brandTag: {
    color: '#CBD5E1',
    fontSize: 11,
    fontWeight: '600',
  },
  heroHeadline: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  heroSub: {
    color: '#CBD5E1',
    fontSize: 13,
    lineHeight: 19,
    marginTop: 6,
  },
  formScroll: {
    padding: 18,
    paddingTop: 20,
    paddingBottom: 40,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 22,
    padding: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardTitle: {
    fontSize: 19,
    fontWeight: '900',
    color: COLORS.ink,
  },
  cardSub: {
    fontSize: 12.5,
    color: COLORS.muted,
    marginTop: 3,
    marginBottom: 16,
  },
  errBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.roseBg,
    borderWidth: 1,
    borderColor: COLORS.roseBorder,
    padding: 11,
    borderRadius: 12,
    marginBottom: 14,
  },
  errText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.rose,
  },
  serverBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 14,
    paddingVertical: 8,
  },
  serverBtnText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.muted,
  },
  roleNote: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 18,
  },
  roleNoteText: {
    fontSize: 11.5,
    color: COLORS.muted,
    fontWeight: '600',
  },
  modalBg: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    padding: 20,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.ink,
  },
  modalSub: {
    fontSize: 12,
    color: COLORS.muted,
    marginTop: 3,
    marginBottom: 14,
  },
  presetChip: {
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderColor: COLORS.borderDark,
    borderRadius: 99,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  presetText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
});
