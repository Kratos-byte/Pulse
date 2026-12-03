import { Clock } from '../clock.js';
import { AppError } from '../errors.js';
import { Store } from '../store.js';
import { Call, SerializedCall, User } from '../types.js';
import { WalletService } from './walletService.js';

export const MINUTE_MS = 60_000;
export const HEARTBEAT_INTERVAL_MS = 15_000;

/**
 * ₹1 per started minute:
 *  - 0ms .. 60,000ms (0s .. 60s) -> 1 minute started
 *  - 60,001ms .. 120,000ms (61s .. 120s) -> 2 minutes started
 */
export function startedMinutesForElapsed(elapsedMs: number): number {
  if (elapsedMs <= 0) return 1;
  return Math.ceil(elapsedMs / MINUTE_MS);
}

export class CallService {
  constructor(
    private readonly store: Store,
    private readonly walletService: WalletService,
    private readonly clock: Clock,
  ) {}

  listListeners() {
    return Array.from(this.store.listenersById.values()).map((l) => ({
      id: l.id,
      name: l.name,
      bio: l.bio,
      rate_per_minute: l.ratePerMinute,
      status: l.status,
    }));
  }

  /**
   * Starts a call to a listener (auto-accepted).
   * Billing choice: debit the first minute (₹1) immediately on connect.
   * Safe against double taps via:
   *  1) explicit client_request_id / Idempotency-Key replay, and
   *  2) returning the existing active call if the caller is already connected to this listener.
   */
  startCall(
    user: User,
    rawListenerId: unknown,
    clientRequestId?: string,
  ): { created: boolean; call: SerializedCall; wallet: { balance: number; currency: 'INR' } } {
    if (typeof rawListenerId !== 'string' || !rawListenerId.trim()) {
      throw new AppError(400, 'invalid_listener', 'listener_id is required.');
    }
    const listenerId = rawListenerId.trim();
    const listener = this.store.listenersById.get(listenerId);
    if (!listener) {
      throw new AppError(404, 'listener_not_found', 'Listener not found.');
    }

    const nowMs = this.clock.now();

    // 1. Idempotency key match (handles retried requests & client double taps).
    if (clientRequestId) {
      const requestKey = `${user.id}:${clientRequestId}`;
      const existingCallId = this.store.callsByRequestKey.get(requestKey);
      if (existingCallId) {
        const existing = this.store.callsById.get(existingCallId);
        if (existing) {
          this.settleBilling(existing, user, nowMs, false);
          return {
            created: false,
            call: this.serializeCall(existing, user, nowMs),
            wallet: { balance: user.balance, currency: 'INR' },
          };
        }
      }
    }

    // 2. Single-active-call invariant (handles rapid double tap even without a shared key).
    const activeCall = this.store.findActiveCallForCaller(user.id);
    if (activeCall) {
      this.settleBilling(activeCall, user, nowMs, true);
      if (activeCall.status === 'active') {
        if (activeCall.listenerId === listener.id) {
          return {
            created: false,
            call: this.serializeCall(activeCall, user, nowMs),
            wallet: { balance: user.balance, currency: 'INR' },
          };
        }
        throw new AppError(
          409,
          'active_call_exists',
          'You already have an active call in progress.',
          { active_call_id: activeCall.id },
        );
      }
    }

    // 3. Verify caller can pay for minute 1 before creating the call.
    if (user.balance < listener.ratePerMinute) {
      throw new AppError(
        402,
        'insufficient_balance',
        `Minimum ₹${listener.ratePerMinute} required to start a call. Please top up your wallet.`,
        { balance: user.balance, required: listener.ratePerMinute },
      );
    }

    // 4. Create call (auto-accepted) and immediately debit minute 1.
    const callId = this.store.nextId('call');
    const minuteOneKey = `${callId}:minute:1`;

    this.walletService.debitForCallMinute(
      user,
      listener.ratePerMinute,
      callId,
      1,
      listener.name,
      nowMs,
    );
    this.store.billedMinuteKeys.add(minuteOneKey);

    const call: Call = {
      id: callId,
      callerId: user.id,
      listenerId: listener.id,
      listenerName: listener.name,
      ratePerMinute: listener.ratePerMinute,
      status: 'active',
      startedAtMs: nowMs,
      endedAtMs: null,
      lastHeartbeatAtMs: nowMs,
      endReason: null,
      billedMinutes: 1,
      totalCharged: listener.ratePerMinute,
      clientRequestId,
    };

    this.store.callsById.set(call.id, call);
    if (clientRequestId) {
      this.store.callsByRequestKey.set(`${user.id}:${clientRequestId}`, call.id);
    }

    return {
      created: true,
      call: this.serializeCall(call, user, nowMs),
      wallet: { balance: user.balance, currency: 'INR' },
    };
  }

  heartbeat(user: User, callId: string) {
    const call = this.requireOwnedCall(user, callId);
    const nowMs = this.clock.now();

    if (call.status === 'active') {
      call.lastHeartbeatAtMs = nowMs;
      this.settleBilling(call, user, nowMs, true);
    }

    return {
      call: this.serializeCall(call, user, nowMs),
      wallet: { balance: user.balance, currency: 'INR' as const },
    };
  }

  endCall(user: User, callId: string) {
    const call = this.requireOwnedCall(user, callId);
    const nowMs = this.clock.now();

    if (call.status === 'active') {
      // Settle any started minute up to hang-up time (e.g. a 61-second call bills ₹2).
      this.settleBilling(call, user, nowMs, false);

      if (call.status === 'active') {
        call.status = 'ended';
        call.endReason = 'caller_hangup';
        call.endedAtMs = nowMs;
      }
    }

    return {
      call: this.serializeCall(call, user, nowMs),
      wallet: { balance: user.balance, currency: 'INR' as const },
    };
  }

  getActiveCall(user: User) {
    const nowMs = this.clock.now();
    const active = this.store.findActiveCallForCaller(user.id);
    if (!active) {
      return {
        call: null,
        wallet: { balance: user.balance, currency: 'INR' as const },
      };
    }

    this.settleBilling(active, user, nowMs, true);

    return {
      call: active.status === 'active' ? this.serializeCall(active, user, nowMs) : null,
      wallet: { balance: user.balance, currency: 'INR' as const },
    };
  }

  /**
   * Core idempotent billing engine.
   * Each started minute (1, 2, 3, ...) has a unique key `${callId}:minute:${m}` so
   * multiple heartbeats in the same minute can never bill twice.
   * When balance cannot cover the next minute, the call auto-ends immediately with no extra debit.
   */
  private settleBilling(call: Call, user: User, nowMs: number, isHeartbeat: boolean): void {
    if (call.status !== 'active') return;

    const elapsedMs = Math.max(0, nowMs - call.startedAtMs);
    const requiredMinutes = startedMinutesForElapsed(elapsedMs);

    for (let minute = call.billedMinutes + 1; minute <= requiredMinutes; minute++) {
      const billingKey = `${call.id}:minute:${minute}`;
      if (this.store.billedMinuteKeys.has(billingKey)) {
        continue;
      }

      if (user.balance < call.ratePerMinute) {
        // Cannot afford this started minute -> auto-end immediately with NO extra debit.
        call.status = 'ended';
        call.endReason = 'insufficient_balance';
        call.endedAtMs = nowMs;
        return;
      }

      this.walletService.debitForCallMinute(
        user,
        call.ratePerMinute,
        call.id,
        minute,
        call.listenerName,
        nowMs,
      );
      this.store.billedMinuteKeys.add(billingKey);
      call.billedMinutes = minute;
      call.totalCharged += call.ratePerMinute;
    }

    // If a heartbeat lands right on the end of the last paid minute (e.g. t = 60.0s)
    // and the caller has ₹0 left to fund the next second, auto-end cleanly.
    if (
      isHeartbeat &&
      elapsedMs >= call.billedMinutes * MINUTE_MS &&
      user.balance < call.ratePerMinute
    ) {
      call.status = 'ended';
      call.endReason = 'insufficient_balance';
      call.endedAtMs = nowMs;
    }
  }

  private requireOwnedCall(user: User, callId: string): Call {
    const call = this.store.callsById.get(callId);
    if (!call || call.callerId !== user.id) {
      throw new AppError(404, 'call_not_found', 'Call not found.');
    }
    return call;
  }

  private serializeCall(call: Call, user: User, nowMs: number): SerializedCall {
    const referenceMs = call.status === 'ended' && call.endedAtMs !== null ? call.endedAtMs : nowMs;
    const elapsedMs = Math.max(0, referenceMs - call.startedAtMs);
    const elapsedSeconds = Math.floor(elapsedMs / 1000);

    let nextHeartbeatMs: number | null = null;
    if (call.status === 'active') {
      const paidUntilMs = call.startedAtMs + call.billedMinutes * MINUTE_MS;
      const remainingPaidMs = Math.max(0, paidUntilMs - nowMs);
      // Normal cadence is 15s; right near a minute boundary, nudge just past :00
      // so the balance tick or zero-balance auto-end happens promptly without a 15s lag.
      nextHeartbeatMs =
        remainingPaidMs < HEARTBEAT_INTERVAL_MS
          ? Math.min(HEARTBEAT_INTERVAL_MS, Math.max(500, remainingPaidMs + 250))
          : HEARTBEAT_INTERVAL_MS;
    }

    return {
      id: call.id,
      listener_id: call.listenerId,
      listener_name: call.listenerName,
      status: call.status,
      started_at: new Date(call.startedAtMs).toISOString(),
      ended_at: call.endedAtMs !== null ? new Date(call.endedAtMs).toISOString() : null,
      end_reason: call.endReason,
      elapsed_seconds: elapsedSeconds,
      billed_minutes: call.billedMinutes,
      rate_per_minute: call.ratePerMinute,
      total_charged: call.totalCharged,
      heartbeat_interval_seconds: HEARTBEAT_INTERVAL_MS / 1000,
      next_heartbeat_ms: nextHeartbeatMs,
    };
  }
}
