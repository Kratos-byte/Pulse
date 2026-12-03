import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { api } from '../api';
import { CallActionResponse, CallSnapshot } from '../types';

function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

interface InCallScreenProps {
  apiBaseUrl: string;
  token: string;
  initialCall: CallActionResponse;
  onDone: () => void;
}

export function InCallScreen({
  apiBaseUrl,
  token,
  initialCall,
  onDone,
}: InCallScreenProps) {
  const [call, setCall] = useState<CallSnapshot>(initialCall.call);
  const [balance, setBalance] = useState<number>(initialCall.wallet.balance);
  const [displayElapsed, setDisplayElapsed] = useState<number>(
    initialCall.call.elapsed_seconds,
  );
  const [heartbeatCount, setHeartbeatCount] = useState<number>(0);
  const [ending, setEnding] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const isEndingRef = useRef(false);
  const heartbeatTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeCallId = call.id;
  const isActive = call.status === 'active';

  // Smooth 1-second UI tick anchored to server elapsed_seconds; snaps to server on every heartbeat/end.
  useEffect(() => {
    setDisplayElapsed(call.elapsed_seconds);
    if (!isActive) return;

    const interval = setInterval(() => {
      setDisplayElapsed((prev) => prev + 1);
    }, 1000);

    return () => clearInterval(interval);
  }, [call.elapsed_seconds, heartbeatCount, isActive]);

  // Chained heartbeat timer driven by server's next_heartbeat_ms (default 15s).
  useEffect(() => {
    if (!isActive) return;

    let cancelled = false;
    const delayMs = call.next_heartbeat_ms ?? call.heartbeat_interval_seconds * 1000;

    heartbeatTimerRef.current = setTimeout(async () => {
      if (cancelled || isEndingRef.current) return;
      try {
        const res = await api.sendHeartbeat(apiBaseUrl, token, activeCallId);
        if (cancelled) return;
        setError(null);
        setCall(res.call);
        setBalance(res.wallet.balance);
        setHeartbeatCount((c) => c + 1);
      } catch (err) {
        if (cancelled) return;
        setError(
          err instanceof Error
            ? `Heartbeat failed: ${err.message}`
            : 'Heartbeat failed. Retrying…',
        );
        // Trigger a retry cycle on the next heartbeat interval.
        setHeartbeatCount((c) => c + 1);
      }
    }, delayMs);

    return () => {
      cancelled = true;
      if (heartbeatTimerRef.current) {
        clearTimeout(heartbeatTimerRef.current);
        heartbeatTimerRef.current = null;
      }
    };
  }, [
    activeCallId,
    apiBaseUrl,
    call.heartbeat_interval_seconds,
    call.next_heartbeat_ms,
    heartbeatCount,
    isActive,
    token,
  ]);

  async function handleEndCall() {
    if (isEndingRef.current || !isActive) return;
    isEndingRef.current = true;
    setEnding(true);
    setError(null);

    if (heartbeatTimerRef.current) {
      clearTimeout(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    }

    try {
      const res = await api.endCall(apiBaseUrl, token, activeCallId);
      setCall(res.call);
      setBalance(res.wallet.balance);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to end call.');
    } finally {
      isEndingRef.current = false;
      setEnding(false);
    }
  }

  const autoEndedAtZero =
    call.status === 'ended' && call.end_reason === 'insufficient_balance';

  return (
    <View style={styles.container}>
      <View style={styles.topSection}>
        <View
          style={[
            styles.statusPill,
            isActive ? styles.statusActive : autoEndedAtZero ? styles.statusZero : styles.statusEnded,
          ]}
        >
          <View
            style={[
              styles.statusDot,
              { backgroundColor: isActive ? '#16A34A' : autoEndedAtZero ? '#DC2626' : '#64748B' },
            ]}
          />
          <Text style={styles.statusText}>
            {isActive
              ? 'Connected · Mock Audio'
              : autoEndedAtZero
                ? 'Auto-Ended · Balance ₹0'
                : 'Call Ended'}
          </Text>
        </View>

        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{call.listener_name.slice(0, 1)}</Text>
        </View>

        <Text style={styles.listenerName}>{call.listener_name}</Text>
        <Text style={styles.timer}>{formatDuration(displayElapsed)}</Text>
        <Text style={styles.syncCaption}>
          {isActive
            ? `Server synced at ${formatDuration(call.elapsed_seconds)} · Heartbeat every ${call.heartbeat_interval_seconds}s`
            : `Final server duration: ${formatDuration(call.elapsed_seconds)}`}
        </Text>
      </View>

      {/* Server-Authoritative Billing Stats */}
      <View style={styles.statsCard}>
        <View style={styles.statItem}>
          <Text style={styles.statLabel}>REMAINING BALANCE</Text>
          <Text
            style={[
              styles.statValue,
              balance === 0 ? styles.zeroBalanceText : styles.balanceText,
            ]}
          >
            ₹{balance}
          </Text>
        </View>
        <View style={styles.divider} />
        <View style={styles.statItem}>
          <Text style={styles.statLabel}>CHARGED (SERVER)</Text>
          <Text style={styles.statValue}>₹{call.total_charged}</Text>
        </View>
        <View style={styles.divider} />
        <View style={styles.statItem}>
          <Text style={styles.statLabel}>BILLED MINS</Text>
          <Text style={styles.statValue}>{call.billed_minutes}</Text>
        </View>
      </View>

      {isActive && balance === 0 && (
        <View style={styles.warningBanner}>
          <Text style={styles.warningText}>
            Wallet balance is ₹0. Call will end automatically when minute {call.billed_minutes} finishes.
          </Text>
        </View>
      )}

      {!isActive && (
        <View
          style={[
            styles.finishBanner,
            autoEndedAtZero ? styles.finishBannerZero : styles.finishBannerNormal,
          ]}
        >
          <Text
            style={[
              styles.finishBannerTitle,
              autoEndedAtZero ? { color: '#991B1B' } : { color: '#0F172A' },
            ]}
          >
            {autoEndedAtZero
              ? 'Call auto-ended at zero balance'
              : 'Call finished'}
          </Text>
          <Text style={styles.finishBannerBody}>
            {autoEndedAtZero
              ? `Your balance reached ₹0 after ${call.billed_minutes} billed minute(s) (₹${call.total_charged} total). No extra debit was applied.`
              : `Charged ₹${call.total_charged} for ${call.billed_minutes} started minute(s). Remaining balance: ₹${balance}.`}
          </Text>
        </View>
      )}

      {error && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      <View style={styles.actions}>
        {isActive ? (
          <Pressable
            style={[styles.endButton, ending && styles.buttonDisabled]}
            onPress={handleEndCall}
            disabled={ending}
          >
            {ending ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.endButtonText}>End Call</Text>
            )}
          </Pressable>
        ) : (
          <Pressable style={styles.backButton} onPress={onDone}>
            <Text style={styles.backButtonText}>Back to Home</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 20,
    justifyContent: 'space-between',
  },
  topSection: {
    alignItems: 'center',
    marginTop: 20,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    marginBottom: 24,
  },
  statusActive: {
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
  },
  statusEnded: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  statusZero: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 8,
  },
  statusText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0F172A',
  },
  avatar: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: '#1D4ED8',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  avatarText: {
    color: '#FFFFFF',
    fontSize: 34,
    fontWeight: '700',
  },
  listenerName: {
    fontSize: 24,
    fontWeight: '700',
    color: '#0F172A',
  },
  timer: {
    fontSize: 48,
    fontWeight: '700',
    color: '#0F172A',
    marginTop: 10,
    fontVariant: ['tabular-nums'],
  },
  syncCaption: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 6,
  },
  statsCard: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingVertical: 18,
    paddingHorizontal: 10,
    alignItems: 'center',
  },
  statItem: {
    flex: 1,
    alignItems: 'center',
  },
  statLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#64748B',
    letterSpacing: 0.5,
  },
  statValue: {
    fontSize: 24,
    fontWeight: '700',
    color: '#0F172A',
    marginTop: 6,
  },
  balanceText: {
    color: '#15803D',
  },
  zeroBalanceText: {
    color: '#DC2626',
  },
  divider: {
    width: 1,
    height: 36,
    backgroundColor: '#E2E8F0',
  },
  warningBanner: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    padding: 12,
  },
  warningText: {
    color: '#92400E',
    fontSize: 13,
    textAlign: 'center',
  },
  finishBanner: {
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
  },
  finishBannerNormal: {
    backgroundColor: '#F8FAFC',
    borderColor: '#CBD5E1',
  },
  finishBannerZero: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  finishBannerTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 4,
  },
  finishBannerBody: {
    fontSize: 13,
    color: '#334155',
    lineHeight: 19,
  },
  errorBox: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    padding: 10,
  },
  errorText: {
    color: '#B91C1C',
    fontSize: 13,
    textAlign: 'center',
  },
  actions: {
    marginBottom: 12,
  },
  endButton: {
    backgroundColor: '#DC2626',
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: 'center',
  },
  endButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  backButton: {
    backgroundColor: '#0F172A',
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: 'center',
  },
  backButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
});
