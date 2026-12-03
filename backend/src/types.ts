export interface User {
  id: string;
  phone: string;
  name: string;
  balance: number; // integer INR (₹)
}

export interface Listener {
  id: string;
  name: string;
  bio: string;
  ratePerMinute: number; // integer INR (₹) per started minute
  status: 'available' | 'offline';
}

export interface OtpRecord {
  phone: string;
  code: string;
  expiresAtMs: number;
}

export interface Session {
  token: string;
  userId: string;
  createdAtMs: number;
}

export type LedgerEntryType = 'topup' | 'call_debit';

export interface LedgerEntry {
  id: string;
  userId: string;
  type: LedgerEntryType;
  amount: number; // positive for topup, negative for debit
  balanceAfter: number;
  description: string;
  callId?: string;
  idempotencyKey?: string;
  createdAtMs: number;
}

export type CallStatus = 'active' | 'ended';
export type CallEndReason = 'caller_hangup' | 'insufficient_balance' | null;

export interface Call {
  id: string;
  callerId: string;
  listenerId: string;
  listenerName: string;
  ratePerMinute: number;
  status: CallStatus;
  startedAtMs: number;
  endedAtMs: number | null;
  lastHeartbeatAtMs: number;
  endReason: CallEndReason;
  billedMinutes: number;
  totalCharged: number;
  clientRequestId?: string;
}

export interface SerializedCall {
  id: string;
  listener_id: string;
  listener_name: string;
  status: CallStatus;
  started_at: string;
  ended_at: string | null;
  end_reason: CallEndReason;
  elapsed_seconds: number;
  billed_minutes: number;
  rate_per_minute: number;
  total_charged: number;
  heartbeat_interval_seconds: number;
  next_heartbeat_ms: number | null;
}

export interface ApiError {
  status: number;
  code: string;
  message: string;
  details?: Record<string, unknown>;
}
