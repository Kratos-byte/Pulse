import { Platform } from 'react-native';
import {
  CallActionResponse,
  CallSnapshot,
  Listener,
  OtpRequestResponse,
  OtpVerifyResponse,
  TopUpResponse,
  WalletResponse,
} from './types';

export function getDefaultApiBaseUrl(): string {
  const envUrl = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (envUrl) return envUrl.replace(/\/+$/, '');
  if (Platform.OS === 'android') return 'http://10.0.2.2:3000';
  return 'http://localhost:3000';
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function apiFetch<T>(
  baseUrl: string,
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
): Promise<T> {
  const normalizedBase = baseUrl.trim().replace(/\/+$/, '');
  const headers: Record<string, string> = {
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    ...(options.headers ?? {}),
  };

  let res: Response;
  try {
    res = await fetch(`${normalizedBase}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiClientError(
      0,
      'network_error',
      `Cannot reach backend at ${normalizedBase}. Make sure the server is running.`,
    );
  }

  let payload: any = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }

  if (!res.ok) {
    throw new ApiClientError(
      res.status,
      payload?.error ?? 'request_failed',
      payload?.message ?? `Request failed (${res.status})`,
    );
  }

  return payload as T;
}

export const api = {
  requestOtp(baseUrl: string, phone: string) {
    return apiFetch<OtpRequestResponse>(baseUrl, '/auth/otp/request', {
      method: 'POST',
      body: { phone },
    });
  },

  verifyOtp(baseUrl: string, phone: string, code: string) {
    return apiFetch<OtpVerifyResponse>(baseUrl, '/auth/otp/verify', {
      method: 'POST',
      body: { phone, code },
    });
  },

  getWallet(baseUrl: string, token: string) {
    return apiFetch<WalletResponse>(baseUrl, '/wallet', { token });
  },

  topUpWallet(baseUrl: string, token: string, amount: number) {
    return apiFetch<TopUpResponse>(baseUrl, '/wallet/topups', {
      method: 'POST',
      token,
      body: { amount },
    });
  },

  getListeners(baseUrl: string, token: string) {
    return apiFetch<{ listeners: Listener[] }>(baseUrl, '/listeners', { token });
  },

  getActiveCall(baseUrl: string, token: string) {
    return apiFetch<{ call: CallSnapshot | null; wallet: { balance: number; currency: 'INR' } }>(
      baseUrl,
      '/calls/active',
      { token },
    );
  },

  startCall(baseUrl: string, token: string, listenerId: string, clientRequestId: string) {
    return apiFetch<CallActionResponse>(baseUrl, '/calls', {
      method: 'POST',
      token,
      headers: { 'Idempotency-Key': clientRequestId },
      body: { listener_id: listenerId, client_request_id: clientRequestId },
    });
  },

  sendHeartbeat(baseUrl: string, token: string, callId: string) {
    return apiFetch<CallActionResponse>(baseUrl, `/calls/${callId}/heartbeat`, {
      method: 'POST',
      token,
    });
  },

  endCall(baseUrl: string, token: string, callId: string) {
    return apiFetch<CallActionResponse>(baseUrl, `/calls/${callId}/end`, {
      method: 'POST',
      token,
    });
  },
};
