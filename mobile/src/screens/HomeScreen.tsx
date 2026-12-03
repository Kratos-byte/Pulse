import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { api } from '../api';
import { AuthUser, CallActionResponse, Listener, WalletTransaction } from '../types';

const TOPUP_AMOUNTS = [1, 2, 5, 10];

interface HomeScreenProps {
  apiBaseUrl: string;
  token: string;
  user: AuthUser;
  onCallStarted: (response: CallActionResponse) => void;
  onSignOut: () => void;
}

export function HomeScreen({
  apiBaseUrl,
  token,
  user,
  onCallStarted,
  onSignOut,
}: HomeScreenProps) {
  const [balance, setBalance] = useState<number>(user.balance);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [listeners, setListeners] = useState<Listener[]>([]);
  const [loading, setLoading] = useState(true);
  const [topUpAmountInFlight, setTopUpAmountInFlight] = useState<number | null>(null);
  const [startingCallId, setStartingCallId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Ref guard prevents rapid double-taps from issuing two POST /calls requests
  // before React re-renders the disabled state.
  const startingCallRef = useRef(false);
  const requestIdRef = useRef<string | null>(null);

  const loadData = useCallback(async () => {
    setError(null);
    try {
      const [walletRes, listenersRes, activeRes] = await Promise.all([
        api.getWallet(apiBaseUrl, token),
        api.getListeners(apiBaseUrl, token),
        api.getActiveCall(apiBaseUrl, token),
      ]);
      setBalance(walletRes.balance);
      setTransactions(walletRes.transactions);
      setListeners(listenersRes.listeners);

      // Rejoin an already-active call if one exists on the server.
      if (activeRes.call && activeRes.call.status === 'active') {
        onCallStarted({ call: activeRes.call, wallet: activeRes.wallet });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load account data.');
    } finally {
      setLoading(false);
    }
  }, [apiBaseUrl, token, onCallStarted]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleTopUp(amount: number) {
    if (topUpAmountInFlight !== null) return;
    setError(null);
    setNotice(null);
    setTopUpAmountInFlight(amount);
    try {
      const res = await api.topUpWallet(apiBaseUrl, token, amount);
      setBalance(res.balance);
      setNotice(`Added ₹${res.credited}. Server balance: ₹${res.balance}.`);
      // Refresh ledger from server.
      const walletRes = await api.getWallet(apiBaseUrl, token);
      setBalance(walletRes.balance);
      setTransactions(walletRes.transactions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Top-up failed.');
    } finally {
      setTopUpAmountInFlight(null);
    }
  }

  async function handleStartCall(listener: Listener) {
    if (startingCallRef.current) return;
    startingCallRef.current = true;
    setStartingCallId(listener.id);
    setError(null);
    setNotice(null);

    const clientRequestId =
      requestIdRef.current ?? `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    requestIdRef.current = clientRequestId;

    try {
      const res = await api.startCall(apiBaseUrl, token, listener.id, clientRequestId);
      requestIdRef.current = null;
      setBalance(res.wallet.balance);
      onCallStarted(res);
    } catch (err) {
      requestIdRef.current = null;
      setError(err instanceof Error ? err.message : 'Unable to start call.');
    } finally {
      startingCallRef.current = false;
      setStartingCallId(null);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.scrollContent}>
      <View style={styles.header}>
        <View>
          <Text style={styles.greeting}>Pulse</Text>
          <Text style={styles.userPhone}>
            {user.name} · {user.phone}
          </Text>
        </View>
        <Pressable style={styles.signOutBtn} onPress={onSignOut}>
          <Text style={styles.signOutText}>Sign Out</Text>
        </Pressable>
      </View>

      {/* Wallet Card */}
      <View style={styles.walletCard}>
        <View style={styles.walletHeaderRow}>
          <Text style={styles.walletLabel}>WALLET BALANCE (SERVER)</Text>
          <Pressable onPress={loadData}>
            <Text style={styles.refreshText}>Refresh</Text>
          </Pressable>
        </View>
        <Text style={styles.balanceValue}>₹{balance}</Text>
        <Text style={styles.walletSub}>
          Billed at ₹1 per started minute · Minute 1 debited on connect
        </Text>

        <Text style={styles.topUpHeading}>Mock Top-Up</Text>
        <View style={styles.topUpRow}>
          {TOPUP_AMOUNTS.map((amount) => {
            const busy = topUpAmountInFlight === amount;
            return (
              <Pressable
                key={amount}
                style={[
                  styles.topUpChip,
                  topUpAmountInFlight !== null && styles.disabledOpacity,
                ]}
                onPress={() => handleTopUp(amount)}
                disabled={topUpAmountInFlight !== null}
              >
                {busy ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.topUpChipText}>+₹{amount}</Text>
                )}
              </Pressable>
            );
          })}
        </View>
      </View>

      {notice && (
        <View style={styles.noticeBox}>
          <Text style={styles.noticeText}>{notice}</Text>
        </View>
      )}

      {error && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      {/* Listeners Section */}
      <Text style={styles.sectionTitle}>Available Listeners</Text>
      {loading ? (
        <ActivityIndicator style={{ marginVertical: 24 }} color="#1D4ED8" />
      ) : (
        listeners.map((listener) => {
          const isCalling = startingCallId === listener.id;
          return (
            <View key={listener.id} style={styles.listenerCard}>
              <View style={styles.listenerInfo}>
                <View style={styles.listenerTitleRow}>
                  <Text style={styles.listenerName}>{listener.name}</Text>
                  <View style={styles.availableBadge}>
                    <View style={styles.greenDot} />
                    <Text style={styles.availableText}>Available</Text>
                  </View>
                </View>
                <Text style={styles.listenerBio}>{listener.bio}</Text>
                <Text style={styles.rateText}>
                  ₹{listener.rate_per_minute} / started minute · Auto-accepts
                </Text>
              </View>

              <Pressable
                style={[
                  styles.callButton,
                  startingCallId !== null && styles.disabledOpacity,
                ]}
                onPress={() => handleStartCall(listener)}
                disabled={startingCallId !== null}
              >
                {isCalling ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.callButtonText}>Call {listener.name}</Text>
                )}
              </Pressable>
            </View>
          );
        })
      )}

      {/* Recent Server Ledger */}
      {transactions.length > 0 && (
        <View style={styles.ledgerSection}>
          <Text style={styles.sectionTitle}>Recent Wallet Ledger</Text>
          <View style={styles.ledgerCard}>
            {transactions.slice(0, 6).map((txn) => (
              <View key={txn.id} style={styles.ledgerRow}>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <Text style={styles.ledgerDesc}>{txn.description}</Text>
                  <Text style={styles.ledgerMeta}>Balance after: ₹{txn.balance_after}</Text>
                </View>
                <Text
                  style={[
                    styles.ledgerAmount,
                    txn.amount >= 0 ? styles.amountCredit : styles.amountDebit,
                  ]}
                >
                  {txn.amount >= 0 ? `+₹${txn.amount}` : `-₹${Math.abs(txn.amount)}`}
                </Text>
              </View>
            ))}
          </View>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    padding: 20,
    paddingBottom: 36,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 18,
  },
  greeting: {
    fontSize: 24,
    fontWeight: '700',
    color: '#0F172A',
  },
  userPhone: {
    fontSize: 13,
    color: '#64748B',
    marginTop: 2,
  },
  signOutBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
  },
  signOutText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
  },
  walletCard: {
    backgroundColor: '#0F172A',
    borderRadius: 18,
    padding: 20,
    marginBottom: 16,
  },
  walletHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  walletLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#94A3B8',
    letterSpacing: 0.8,
  },
  refreshText: {
    fontSize: 12,
    color: '#93C5FD',
    fontWeight: '600',
  },
  balanceValue: {
    fontSize: 42,
    fontWeight: '700',
    color: '#FFFFFF',
    marginTop: 6,
  },
  walletSub: {
    fontSize: 12,
    color: '#CBD5E1',
    marginTop: 4,
  },
  topUpHeading: {
    fontSize: 12,
    fontWeight: '600',
    color: '#94A3B8',
    marginTop: 18,
    marginBottom: 8,
  },
  topUpRow: {
    flexDirection: 'row',
    gap: 8,
  },
  topUpChip: {
    flex: 1,
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  topUpChipText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  noticeBox: {
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: 10,
    padding: 10,
    marginBottom: 14,
  },
  noticeText: {
    color: '#166534',
    fontSize: 13,
  },
  errorBox: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    padding: 10,
    marginBottom: 14,
  },
  errorText: {
    color: '#B91C1C',
    fontSize: 13,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 10,
    marginTop: 4,
  },
  listenerCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 14,
  },
  listenerInfo: {
    marginBottom: 14,
  },
  listenerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  listenerName: {
    fontSize: 19,
    fontWeight: '700',
    color: '#0F172A',
  },
  availableBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F0FDF4',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  greenDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#16A34A',
    marginRight: 6,
  },
  availableText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#15803D',
  },
  listenerBio: {
    fontSize: 13,
    color: '#475569',
    marginTop: 6,
  },
  rateText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#1D4ED8',
    marginTop: 6,
  },
  callButton: {
    backgroundColor: '#16A34A',
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  callButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  disabledOpacity: {
    opacity: 0.6,
  },
  ledgerSection: {
    marginTop: 10,
  },
  ledgerCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  ledgerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  ledgerDesc: {
    fontSize: 13,
    color: '#1E293B',
    fontWeight: '500',
  },
  ledgerMeta: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  ledgerAmount: {
    fontSize: 14,
    fontWeight: '700',
  },
  amountCredit: {
    color: '#15803D',
  },
  amountDebit: {
    color: '#B91C1C',
  },
});
