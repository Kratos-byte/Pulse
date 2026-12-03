import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { api } from '../api';
import { AuthUser } from '../types';

const SEEDED_PHONE = '+910000000001';

interface LoginScreenProps {
  apiBaseUrl: string;
  onChangeApiBaseUrl: (url: string) => void;
  onLoggedIn: (token: string, user: AuthUser) => void;
}

export function LoginScreen({
  apiBaseUrl,
  onChangeApiBaseUrl,
  onLoggedIn,
}: LoginScreenProps) {
  const [phone, setPhone] = useState(SEEDED_PHONE);
  const [code, setCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showServerConfig, setShowServerConfig] = useState(false);

  async function handleRequestOtp() {
    if (loading) return;
    setError(null);
    setLoading(true);
    try {
      const res = await api.requestOtp(apiBaseUrl, phone);
      setOtpSent(true);
      setDevCode(res.dev_code ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to request OTP.');
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyOtp() {
    if (loading) return;
    setError(null);
    setLoading(true);
    try {
      const res = await api.verifyOtp(apiBaseUrl, phone, code);
      onLoggedIn(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to verify OTP.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <View style={styles.container}>
      <View style={styles.brandBlock}>
        <View style={styles.logoCircle}>
          <Text style={styles.logoText}>P</Text>
        </View>
        <Text style={styles.title}>Pulse</Text>
        <Text style={styles.subtitle}>Pay-per-minute audio calls · Server-verified billing</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>Phone Number</Text>
        <TextInput
          style={styles.input}
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          autoCapitalize="none"
          placeholder="+910000000001"
          editable={!loading}
        />
        <Text style={styles.hint}>Seeded caller: {SEEDED_PHONE} (starts at ₹0)</Text>

        <Pressable
          style={[styles.secondaryButton, loading && styles.buttonDisabled]}
          onPress={handleRequestOtp}
          disabled={loading}
        >
          {loading && !otpSent ? (
            <ActivityIndicator color="#1D4ED8" />
          ) : (
            <Text style={styles.secondaryButtonText}>
              {otpSent ? 'Resend OTP' : 'Send OTP'}
            </Text>
          )}
        </Pressable>

        {otpSent && (
          <View style={styles.otpSection}>
            {devCode && (
              <Pressable
                style={styles.devCodeBanner}
                onPress={() => setCode(devCode)}
              >
                <Text style={styles.devCodeTitle}>Mock SMS (Dev Mode)</Text>
                <Text style={styles.devCodeValue}>
                  Code: {devCode} — tap to fill
                </Text>
              </Pressable>
            )}

            <Text style={styles.label}>6-Digit OTP</Text>
            <TextInput
              style={styles.input}
              value={code}
              onChangeText={setCode}
              keyboardType="number-pad"
              maxLength={6}
              placeholder="Enter 6-digit code"
              editable={!loading}
            />

            <Pressable
              style={[
                styles.primaryButton,
                (loading || code.trim().length < 6) && styles.buttonDisabled,
              ]}
              onPress={handleVerifyOtp}
              disabled={loading || code.trim().length < 6}
            >
              {loading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryButtonText}>Verify & Sign In</Text>
              )}
            </Pressable>
          </View>
        )}

        {error && (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}
      </View>

      <Pressable
        style={styles.serverToggle}
        onPress={() => setShowServerConfig((v) => !v)}
      >
        <Text style={styles.serverToggleText}>
          Backend URL: {apiBaseUrl} {showServerConfig ? '▲' : '▼'}
        </Text>
      </Pressable>

      {showServerConfig && (
        <View style={styles.serverCard}>
          <Text style={styles.hint}>
            Use your PC LAN IP (e.g. http://192.168.1.10:3000) when testing on a physical phone.
          </Text>
          <TextInput
            style={styles.input}
            value={apiBaseUrl}
            onChangeText={onChangeApiBaseUrl}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="http://localhost:3000"
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
  },
  brandBlock: {
    alignItems: 'center',
    marginBottom: 24,
  },
  logoCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#1D4ED8',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  logoText: {
    color: '#FFFFFF',
    fontSize: 26,
    fontWeight: '700',
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    color: '#0F172A',
  },
  subtitle: {
    fontSize: 13,
    color: '#64748B',
    marginTop: 4,
    textAlign: 'center',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 16,
    color: '#0F172A',
    backgroundColor: '#F8FAFC',
  },
  hint: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 6,
    marginBottom: 14,
  },
  otpSection: {
    marginTop: 16,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  devCodeBanner: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 10,
    padding: 12,
    marginBottom: 14,
  },
  devCodeTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1D4ED8',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  devCodeValue: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1E3A8A',
    marginTop: 2,
  },
  primaryButton: {
    backgroundColor: '#1D4ED8',
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 14,
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
  secondaryButton: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  secondaryButtonText: {
    color: '#1D4ED8',
    fontSize: 15,
    fontWeight: '600',
  },
  buttonDisabled: {
    opacity: 0.55,
  },
  errorBox: {
    marginTop: 14,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    padding: 10,
  },
  errorText: {
    color: '#B91C1C',
    fontSize: 13,
  },
  serverToggle: {
    marginTop: 18,
    alignItems: 'center',
  },
  serverToggleText: {
    fontSize: 12,
    color: '#64748B',
  },
  serverCard: {
    marginTop: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
});
