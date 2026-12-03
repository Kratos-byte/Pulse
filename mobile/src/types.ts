export interface AuthUser {
  id: string;
  phone: string;
  name: string;
  balance: number;
}

export interface OtpRequestResponse {
  ok: true;
  phone: string;
  expires_in_seconds: number;
  dev_code?: string;
}

export interface OtpVerifyResponse {
  token: string;
  user: AuthUser;
}

export interface WalletTransaction {
  id: string;
  type: 'topup' | 'call_debit';
  amount: number;
  balance_after: number;
  description: string;
  call_id: string | null;
  created_at: string;
}

export interface WalletResponse {
  balance: number;
  currency: 'INR';
  symbol: '₹';
  transactions: WalletTransaction[];
}

export interface TopUpResponse {
  balance: number;
  credited: number;
  currency: 'INR';
  symbol: '₹';
  transaction: WalletTransaction;
}

export interface Listener {
  id: string;
  name: string;
  bio: string;
  rate_per_minute: number;
  status: 'available' | 'offline';
}

export type CallStatus = 'active' | 'ended';
export type CallEndReason = 'caller_hangup' | 'insufficient_balance' | null;

export interface CallSnapshot {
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

export interface CallActionResponse {
  call: CallSnapshot;
  wallet: {
    balance: number;
    currency: 'INR';
  };
}
