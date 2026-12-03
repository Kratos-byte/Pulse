import assert from 'node:assert/strict';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { Clock } from '../src/clock.js';
import { OTP_TTL_MS } from '../src/services/authService.js';
import { SEEDED_CALLER_PHONE, SEEDED_LISTENER_ID } from '../src/store.js';

class FakeClock implements Clock {
  private currentMs: number;

  constructor(startMs = Date.parse('2026-12-03T10:00:00.000Z')) {
    this.currentMs = startMs;
  }

  now(): number {
    return this.currentMs;
  }

  advanceSeconds(seconds: number): void {
    this.currentMs += Math.round(seconds * 1000);
  }
}

interface TestHarness {
  clock: FakeClock;
  request: <T = any>(
    method: string,
    path: string,
    options?: { body?: unknown; token?: string; headers?: Record<string, string> },
  ) => Promise<{ status: number; data: T }>;
  loginSeededCaller: () => Promise<string>;
  close: () => Promise<void>;
}

async function createTestHarness(): Promise<TestHarness> {
  const clock = new FakeClock();
  const { app } = createApp({ clock, includeDevCode: true, logMockSms: false });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  async function request<T = any>(
    method: string,
    path: string,
    options: { body?: unknown; token?: string; headers?: Record<string, string> } = {},
  ): Promise<{ status: number; data: T }> {
    const headers: Record<string, string> = {
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.headers ?? {}),
    };

    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const data = (await res.json()) as T;
    return { status: res.status, data };
  }

  async function loginSeededCaller(): Promise<string> {
    const otpReq = await request('POST', '/auth/otp/request', {
      body: { phone: SEEDED_CALLER_PHONE },
    });
    assert.equal(otpReq.status, 200);
    assert.ok(otpReq.data.dev_code, 'expected dev_code in dev/test mode');

    const verify = await request('POST', '/auth/otp/verify', {
      body: { phone: SEEDED_CALLER_PHONE, code: otpReq.data.dev_code },
    });
    assert.equal(verify.status, 200);
    return verify.data.token as string;
  }

  async function close(): Promise<void> {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }

  return { clock, request, loginSeededCaller, close };
}

describe('Pulse backend billing and call lifecycle', () => {
  it('REQUIRED 1: a double heartbeat in the same minute results in only one charge', async () => {
    const h = await createTestHarness();
    try {
      const token = await h.loginSeededCaller();

      // Seeded caller starts at ₹0 -> top up ₹5.
      const topup = await h.request('POST', '/wallet/topups', {
        token,
        body: { amount: 5 },
      });
      assert.equal(topup.status, 201);
      assert.equal(topup.data.balance, 5);

      // Start call -> minute 1 debited on connect (₹5 -> ₹4).
      const start = await h.request('POST', '/calls', {
        token,
        body: { listener_id: SEEDED_LISTENER_ID },
      });
      assert.equal(start.status, 201);
      const callId = start.data.call.id as string;
      assert.equal(start.data.call.billed_minutes, 1);
      assert.equal(start.data.call.total_charged, 1);
      assert.equal(start.data.wallet.balance, 4);

      // Two heartbeats within minute 1 (15s and 30s) -> still only ₹1 charged.
      h.clock.advanceSeconds(15);
      const hb1 = await h.request('POST', `/calls/${callId}/heartbeat`, { token });
      assert.equal(hb1.status, 200);
      assert.equal(hb1.data.call.billed_minutes, 1);
      assert.equal(hb1.data.call.total_charged, 1);
      assert.equal(hb1.data.wallet.balance, 4);

      h.clock.advanceSeconds(15); // t = 30s
      const hb2 = await h.request('POST', `/calls/${callId}/heartbeat`, { token });
      assert.equal(hb2.status, 200);
      assert.equal(hb2.data.call.billed_minutes, 1);
      assert.equal(hb2.data.call.total_charged, 1);
      assert.equal(hb2.data.wallet.balance, 4);

      // Enter minute 2 (t = 61s) -> bills minute 2 (₹4 -> ₹3).
      h.clock.advanceSeconds(31); // t = 61s
      const hb3 = await h.request('POST', `/calls/${callId}/heartbeat`, { token });
      assert.equal(hb3.status, 200);
      assert.equal(hb3.data.call.billed_minutes, 2);
      assert.equal(hb3.data.call.total_charged, 2);
      assert.equal(hb3.data.wallet.balance, 3);

      // Second heartbeat in minute 2 (t = 62s, and again at t = 75s) -> NO extra charge.
      h.clock.advanceSeconds(1); // t = 62s
      const hb4 = await h.request('POST', `/calls/${callId}/heartbeat`, { token });
      assert.equal(hb4.status, 200);
      assert.equal(hb4.data.call.billed_minutes, 2);
      assert.equal(hb4.data.call.total_charged, 2);
      assert.equal(hb4.data.wallet.balance, 3);

      h.clock.advanceSeconds(13); // t = 75s
      const hb5 = await h.request('POST', `/calls/${callId}/heartbeat`, { token });
      assert.equal(hb5.status, 200);
      assert.equal(hb5.data.call.billed_minutes, 2);
      assert.equal(hb5.data.call.total_charged, 2);
      assert.equal(hb5.data.wallet.balance, 3);

      // Verify wallet ledger has exactly 2 call_debit entries (minute 1 and minute 2).
      const wallet = await h.request('GET', '/wallet', { token });
      const debits = wallet.data.transactions.filter(
        (t: { type: string }) => t.type === 'call_debit',
      );
      assert.equal(debits.length, 2);
      assert.equal(wallet.data.balance, 3);
    } finally {
      await h.close();
    }
  });

  it('REQUIRED 2: the call auto-ends at zero balance, with no extra debit', async () => {
    const h = await createTestHarness();
    try {
      const token = await h.loginSeededCaller();

      // Top up ₹2 -> enough for 2 full minutes.
      await h.request('POST', '/wallet/topups', { token, body: { amount: 2 } });

      // t = 0s: connect -> bills minute 1 (balance ₹1).
      const start = await h.request('POST', '/calls', {
        token,
        body: { listener_id: SEEDED_LISTENER_ID },
      });
      const callId = start.data.call.id as string;
      assert.equal(start.data.call.status, 'active');
      assert.equal(start.data.wallet.balance, 1);

      // t = 61s: enters minute 2 -> bills minute 2 (balance ₹0). Call stays active for paid minute 2.
      h.clock.advanceSeconds(61);
      const hbMin2 = await h.request('POST', `/calls/${callId}/heartbeat`, { token });
      assert.equal(hbMin2.data.call.status, 'active');
      assert.equal(hbMin2.data.call.billed_minutes, 2);
      assert.equal(hbMin2.data.call.total_charged, 2);
      assert.equal(hbMin2.data.wallet.balance, 0);

      // t = 90s: still within paid minute 2 -> active, balance still ₹0.
      h.clock.advanceSeconds(29);
      const hbMidMin2 = await h.request('POST', `/calls/${callId}/heartbeat`, { token });
      assert.equal(hbMidMin2.data.call.status, 'active');
      assert.equal(hbMidMin2.data.wallet.balance, 0);

      // t = 121s: enters minute 3 with ₹0 balance -> auto-ends with NO extra debit.
      h.clock.advanceSeconds(31);
      const hbAutoEnd = await h.request('POST', `/calls/${callId}/heartbeat`, { token });
      assert.equal(hbAutoEnd.status, 200);
      assert.equal(hbAutoEnd.data.call.status, 'ended');
      assert.equal(hbAutoEnd.data.call.end_reason, 'insufficient_balance');
      assert.equal(hbAutoEnd.data.call.billed_minutes, 2);
      assert.equal(hbAutoEnd.data.call.total_charged, 2);
      assert.equal(hbAutoEnd.data.wallet.balance, 0);

      // Even a late heartbeat or end call after auto-end causes no extra debit.
      h.clock.advanceSeconds(15);
      const lateHb = await h.request('POST', `/calls/${callId}/heartbeat`, { token });
      assert.equal(lateHb.data.call.status, 'ended');
      assert.equal(lateHb.data.call.total_charged, 2);
      assert.equal(lateHb.data.wallet.balance, 0);

      const wallet = await h.request('GET', '/wallet', { token });
      assert.equal(wallet.data.balance, 0);
      const debits = wallet.data.transactions.filter(
        (t: { type: string }) => t.type === 'call_debit',
      );
      assert.equal(debits.length, 2);
    } finally {
      await h.close();
    }
  });

  it('a 61-second call bills ₹2 on end (even without a heartbeat at 60s), while 60s bills ₹1', async () => {
    const h = await createTestHarness();
    try {
      const token = await h.loginSeededCaller();
      await h.request('POST', '/wallet/topups', { token, body: { amount: 5 } });

      // Call 1: ends at exactly 60s -> bills ₹1.
      const call1 = await h.request('POST', '/calls', {
        token,
        body: { listener_id: SEEDED_LISTENER_ID },
      });
      h.clock.advanceSeconds(60);
      const end1 = await h.request('POST', `/calls/${call1.data.call.id}/end`, { token });
      assert.equal(end1.data.call.status, 'ended');
      assert.equal(end1.data.call.end_reason, 'caller_hangup');
      assert.equal(end1.data.call.billed_minutes, 1);
      assert.equal(end1.data.call.total_charged, 1);
      assert.equal(end1.data.wallet.balance, 4);

      // Call 2: ends at 61s -> bills ₹2.
      const call2 = await h.request('POST', '/calls', {
        token,
        body: { listener_id: SEEDED_LISTENER_ID },
      });
      h.clock.advanceSeconds(61);
      const end2 = await h.request('POST', `/calls/${call2.data.call.id}/end`, { token });
      assert.equal(end2.data.call.status, 'ended');
      assert.equal(end2.data.call.billed_minutes, 2);
      assert.equal(end2.data.call.total_charged, 2);
      assert.equal(end2.data.wallet.balance, 2);

      // Ending an already-ended call is idempotent.
      const end2Again = await h.request('POST', `/calls/${call2.data.call.id}/end`, { token });
      assert.equal(end2Again.status, 200);
      assert.equal(end2Again.data.call.total_charged, 2);
      assert.equal(end2Again.data.wallet.balance, 2);
    } finally {
      await h.close();
    }
  });

  it('start-call is safe against a double tap (with or without idempotency key)', async () => {
    const h = await createTestHarness();
    try {
      const token = await h.loginSeededCaller();
      await h.request('POST', '/wallet/topups', { token, body: { amount: 5 } });

      // Double tap with shared client_request_id.
      const first = await h.request('POST', '/calls', {
        token,
        body: { listener_id: SEEDED_LISTENER_ID, client_request_id: 'tap-123' },
      });
      const second = await h.request('POST', '/calls', {
        token,
        body: { listener_id: SEEDED_LISTENER_ID, client_request_id: 'tap-123' },
      });
      // Third rapid tap without client_request_id while active.
      const third = await h.request('POST', '/calls', {
        token,
        body: { listener_id: SEEDED_LISTENER_ID },
      });

      assert.equal(first.status, 201);
      assert.equal(second.status, 200);
      assert.equal(third.status, 200);
      assert.equal(second.data.call.id, first.data.call.id);
      assert.equal(third.data.call.id, first.data.call.id);
      assert.equal(third.data.wallet.balance, 4, 'only ₹1 should be debited once');
    } finally {
      await h.close();
    }
  });

  it('rejects starting a call when wallet balance is zero', async () => {
    const h = await createTestHarness();
    try {
      const token = await h.loginSeededCaller();
      const wallet = await h.request('GET', '/wallet', { token });
      assert.equal(wallet.data.balance, 0);

      const start = await h.request('POST', '/calls', {
        token,
        body: { listener_id: SEEDED_LISTENER_ID },
      });
      assert.equal(start.status, 402);
      assert.equal(start.data.error, 'insufficient_balance');
    } finally {
      await h.close();
    }
  });

  it('OTP expires after TTL and cannot be replayed once verified', async () => {
    const h = await createTestHarness();
    try {
      // Request OTP and let it expire.
      const req1 = await h.request('POST', '/auth/otp/request', {
        body: { phone: SEEDED_CALLER_PHONE },
      });
      h.clock.advanceSeconds(OTP_TTL_MS / 1000 + 1);
      const expired = await h.request('POST', '/auth/otp/verify', {
        body: { phone: SEEDED_CALLER_PHONE, code: req1.data.dev_code },
      });
      assert.equal(expired.status, 401);
      assert.equal(expired.data.error, 'otp_expired');

      // Request fresh OTP, verify once, replay fails.
      const req2 = await h.request('POST', '/auth/otp/request', {
        body: { phone: SEEDED_CALLER_PHONE },
      });
      const ok = await h.request('POST', '/auth/otp/verify', {
        body: { phone: SEEDED_CALLER_PHONE, code: req2.data.dev_code },
      });
      assert.equal(ok.status, 200);
      assert.ok(ok.data.token);

      const replay = await h.request('POST', '/auth/otp/verify', {
        body: { phone: SEEDED_CALLER_PHONE, code: req2.data.dev_code },
      });
      assert.equal(replay.status, 401);
    } finally {
      await h.close();
    }
  });
});
