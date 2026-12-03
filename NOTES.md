# Pulse — Engineering Notes

**Candidate:** Devang Rana  
**Assessment:** `KNV-ENG-2026-001`  
**Track:** React Native (Expo) + Node.js / TypeScript

---

## Key Design Decisions

### 1. Server as Single Source of Truth
The client never computes charges or subtracts from the wallet balance locally. Every displayed balance, billed minute count, and call status (`active` vs `ended`) comes directly from the backend responses (`POST /calls`, `POST /calls/:id/heartbeat`, `POST /calls/:id/end`, `GET /wallet`). On the in-call screen, the UI smoothly ticks the displayed clock between heartbeats while staying anchored to the server's `elapsed_seconds` and snapping back on every heartbeat and call end.

### 2. Debit First Minute on Connect (vs. Hold + Settle)
On `POST /calls`, the server verifies `balance >= ₹1` and immediately debits ₹1 for minute 1 (`minuteIndex = 1`).
- **Why:** For a small system, an immediate per-started-minute debit avoids a two-phase hold/release state machine and eliminates dangling holds if a client crashes mid-call.
- **Boundary rule:** `startedMinutes(elapsedMs) = elapsedMs <= 0 ? 1 : Math.ceil(elapsedMs / 60_000)`, so `0s–60s` bills ₹1 and `61s–120s` bills ₹2. Both `POST /calls/:id/heartbeat` and `POST /calls/:id/end` run the exact same `settleBilling()` function, ensuring a 61-second call bills ₹2 even if the user taps End before the next heartbeat fires.

### 3. Idempotent Per-Minute Billing
Every billed minute is recorded in `store.billedMinuteKeys` as `${callId}:minute:${minuteIndex}` alongside an append-only ledger entry. Two (or twenty) heartbeats within the same minute hit the same minute index and never produce a second debit. In a SQL database (SQLite/Postgres), this maps directly to a `UNIQUE (call_id, minute_index)` constraint inside a transaction.

### 4. Double-Tap Safety on Start Call
Protected at two layers:
- **Client:** A synchronous `useRef` guard (`startingCallRef`) blocks rapid taps before React re-renders, and each attempt generates a `client_request_id` sent in both the body and `Idempotency-Key` header.
- **Server:** `POST /calls` checks both `callsByRequestKey` and the caller's existing active call (`findActiveCallForCaller`). A duplicate tap to the same listener returns the existing active call (`200 OK`) with no second debit.

### 5. Deterministic Testing via Injectable `Clock`
`AuthService`, `WalletService`, and `CallService` take a `Clock` interface (`now(): number`). Production uses `Date.now()`; the HTTP integration tests inject a `FakeClock` so we can advance time deterministically to `15s`, `30s`, `60s`, `61s`, `121s`, and past OTP expiry without flaky sleeps.

### 6. Compact, Dependency-Light Stack
- **Backend:** Express + TypeScript + in-memory store with an append-only wallet ledger (no native C++ SQLite build dependencies across machines/Node versions, easy to read end-to-end).
- **Client:** Plain Expo + React Native TypeScript with 3 focused screens (`LoginScreen`, `HomeScreen`, `InCallScreen`) — no Redux or heavy navigation boilerplate.

---

## One Thing the AI Got Wrong That I Fixed by Hand

**The bug:** The initial auto-end logic checked `if (user.balance <= 0)` *immediately after debiting a minute* inside `settleBilling()`. That broke prepaid-minute semantics in two ways:
1. If a caller topped up **₹1** and started a call, debiting minute 1 on connect dropped their balance to **₹0** — causing the first heartbeat at `15s` to immediately terminate a minute they had already paid for.
2. If a caller topped up **₹2**, entering minute 2 at `61s` debited ₹1 (leaving ₹0) and ended the call right at `61s` instead of letting them finish minute 2 (`61s–120s`).

**The fix:** Changed `settleBilling()` in `backend/src/services/callService.ts` so auto-end triggers *only* when:
- the call tries to enter a **new** started minute (`minute > call.billedMinutes`) and `user.balance < call.ratePerMinute` (ending immediately with **no extra debit**), or
- a heartbeat arrives at the exact end of the last paid minute (`elapsedMs >= call.billedMinutes * 60_000`) with `user.balance < call.ratePerMinute`.

Also added a small `next_heartbeat_ms` hint from the server so that when a call is within 15 seconds of a minute boundary, the next heartbeat lands right past `:00` instead of lagging up to 15 seconds due to fixed-interval timer jitter.

---

## What Was Deliberately Cut (Per Time-Box Guidance)
- Refresh tokens & persistent database migrations
- Signed payment gateway webhooks
- Listener search / pagination
- Real media / WebRTC and native CallKit / Android Foreground Service audio session
