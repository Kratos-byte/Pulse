# Pulse — Paid Audio-Call App (Assessment `KNV-ENG-2026-001`)

| Field | Value |
| --- | --- |
| **Assessment No.** | `KNV-ENG-2026-001` |
| **Candidate Name** | Devang Rana |
| **Chosen Track** | ☐ iOS — SwiftUI &nbsp;&nbsp; ☐ Android — Kotlin &nbsp;&nbsp; ☑ **RN Expo** |
| **Backend Stack** | Node.js + TypeScript (Express, in-memory store with ledger) |

Pulse is a compact, server-authoritative paid audio-call prototype: a caller signs in via mock OTP, tops up their wallet, and places a mocked audio call to a seeded listener (**Asha**) billed at **₹1 per started minute**. Media is mocked (no WebRTC). The backend is the single source of truth for wallet balance, billing, and call state.

---

## Project Structure

```text
pulse/
├── backend/                  # Node.js + TypeScript HTTP API & test suite
│   ├── src/
│   │   ├── app.ts            # Express routes & auth middleware
│   │   ├── server.ts         # HTTP server entry point
│   │   ├── clock.ts          # Injectable Clock for deterministic billing tests
│   │   ├── store.ts          # In-memory store + seeded caller/listener
│   │   ├── types.ts          # Domain & API response types
│   │   ├── errors.ts         # Structured HTTP AppError
│   │   └── services/
│   │       ├── authService.ts
│   │       ├── walletService.ts
│   │       └── callService.ts
│   └── test/
│       └── billing.test.ts   # Automated HTTP integration tests
├── mobile/                   # React Native + Expo (TypeScript) client
│   ├── App.tsx
│   └── src/
│       ├── api.ts            # Typed API client
│       ├── types.ts          # Shared API response types
│       └── screens/
│           ├── LoginScreen.tsx
│           ├── HomeScreen.tsx
│           └── InCallScreen.tsx
├── NOTES.md                  # Key design decisions & manual fix write-up
└── README.md
```

---

## Billing Rules & Design Choice

- **First-minute billing choice**: **Debit the first minute (₹1) immediately on connect** (`POST /calls`), rather than placing a separate hold.
  - A caller must have at least ₹1 to start a call (otherwise `402 insufficient_balance`).
  - Connecting starts minute 1 and debits ₹1 immediately.
- **Per-started-minute calculation**: `startedMinutes(elapsedMs) = elapsedMs <= 0 ? 1 : Math.ceil(elapsedMs / 60_000)`.
  - `0s` to `60s` → 1 started minute (**₹1**).
  - `61s` to `120s` → 2 started minutes (**₹2**).
- **Idempotent heartbeats**: Every billed minute is tracked under a unique key (`${callId}:minute:${minuteIndex}`). Multiple heartbeats within the same minute never double-charge.
- **Auto-end at zero balance**: When a paid minute finishes and the caller's balance is below ₹1, the server auto-ends the call (`status: "ended"`, `end_reason: "insufficient_balance"`) with **no extra debit**.
- **Double-tap safety on start-call**:
  - Client disables the button via an in-flight ref and attaches a per-attempt `client_request_id`.
  - Server enforces both `client_request_id` (`Idempotency-Key`) replay and a single-active-call-per-caller invariant, returning the existing active call instead of creating a duplicate or charging twice.

---

## Seeded Test Accounts

| Role | Identifier | Initial State |
| --- | --- | --- |
| **Seeded Caller** | `+910000000001` (Devang Rana) | Balance: **₹0** |
| **Seeded Listener** | `listener_asha` (**Asha**) | Rate: **₹1 / started min**, auto-accepts calls |

---

## Prerequisites

- **Node.js** v18+ (tested with Node v24.16.0 and npm 12.2.3)
- For running on a phone: **Expo Go** app (iOS / Android) on the same Wi-Fi network as the backend

---

## 1. Run the Backend

```bash
cd backend
npm install
npm run dev
```

The API starts on `http://0.0.0.0:3000` (accessible locally at `http://localhost:3000`).

- Requesting an OTP logs the 6-digit code in the backend terminal (`[MOCK SMS] OTP for +910000000001: ...`) and also returns it in the dev-only `dev_code` response field.

---

## 2. Run the Automated Tests

```bash
cd backend
npm test
```

The test suite uses Node's built-in test runner (`node:test`) with an injected `FakeClock` against the real Express HTTP endpoints. It verifies:

1. **Double heartbeat in the same minute results in only one charge** (minute 1 and minute 2).
2. **Call auto-ends at zero balance with no extra debit** (including late heartbeats after auto-end).
3. **61-second call bills ₹2** on end (while a 60-second call bills ₹1).
4. **Start-call double-tap safety** (with and without an idempotency key).
5. **Zero-balance call rejection** (`402 insufficient_balance`).
6. **OTP expiry & single-use enforcement**.

---

## 3. Run the Client (React Native + Expo)

```bash
cd mobile
npm install
npx expo start
```

- **Web browser (fastest local demo)**: Press `w` in the Expo terminal (connects to `http://localhost:3000` automatically).
- **Android Emulator**: Press `a` (defaults to `http://10.0.2.2:3000`).
- **Physical Phone (Expo Go)**: Scan the QR code, then tap **Backend URL** on the Login screen and enter your machine's LAN IP (e.g., `http://192.168.1.10:3000`) — or launch with `EXPO_PUBLIC_API_URL=http://<YOUR_LAN_IP>:3000 npx expo start`.

---

## 4. How to Top Up & Place a Call

### In the App
1. Sign in with the pre-filled seeded caller phone `+910000000001` → tap **Send OTP** → tap the shown dev OTP pill (or type the code logged in the backend terminal) → **Verify & Sign In**.
2. On the Home screen, balance starts at **₹0**. Tap **`+₹5`** (or **`+₹2`** to observe auto-end at zero within 2 minutes).
3. Tap **Call Asha**. Minute 1 (₹1) is debited immediately by the server.
4. Watch the in-call screen show elapsed time and server-authoritative balance updating via heartbeats every ~15s. Tap **End Call** or let the balance reach ₹0 to see clean auto-end.

### Via `curl` (optional)
```bash
# 1. Request OTP
curl -s -X POST http://localhost:3000/auth/otp/request \
  -H "Content-Type: application/json" \
  -d '{"phone":"+910000000001"}'

# 2. Verify OTP (replace 123456 with dev_code from step 1)
curl -s -X POST http://localhost:3000/auth/otp/verify \
  -H "Content-Type: application/json" \
  -d '{"phone":"+910000000001","code":"123456"}'

# 3. Top up ₹5 (replace <TOKEN>)
curl -s -X POST http://localhost:3000/wallet/topups \
  -H "Authorization: Bearer <TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"amount":5}'
```

---

## API Reference

| Method & Path | Auth | Request Body | Notes |
| --- | --- | --- | --- |
| `GET /health` | No | — | Health check |
| `POST /auth/otp/request` | No | `{ "phone": "+910000000001" }` | Generates 6-digit OTP (5m TTL), logs mock SMS, returns `dev_code` in dev |
| `POST /auth/otp/verify` | No | `{ "phone": "+910000000001", "code": "123456" }` | Single-use verification; returns `{ token, user }` |
| `GET /wallet` | Bearer | — | Returns `{ balance, currency, symbol, transactions }` |
| `POST /wallet/topups` | Bearer | `{ "amount": 5 }` | Credits positive integer INR amount; appends ledger entry |
| `GET /listeners` | Bearer | — | Returns seeded listener list (`Asha`) |
| `GET /calls/active` | Bearer | — | Returns caller's active call (if any) after settling billing |
| `POST /calls` | Bearer | `{ "listener_id": "listener_asha", "client_request_id"?: "..." }` | Auto-accepts, debits minute 1 (₹1); idempotent against double taps |
| `POST /calls/:id/heartbeat` | Bearer | — | Settles started minutes idempotently; auto-ends if balance hits ₹0 |
| `POST /calls/:id/end` | Bearer | — | Settles up to hang-up time and ends call idempotently |
