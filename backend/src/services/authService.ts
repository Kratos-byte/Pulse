import crypto from 'node:crypto';
import { Clock } from '../clock.js';
import { AppError } from '../errors.js';
import { Store } from '../store.js';
import { User } from '../types.js';

export const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes

function normalizePhone(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new AppError(400, 'invalid_phone', 'Phone number is required.');
  }
  const cleaned = raw.trim().replace(/[\s-]/g, '');
  if (!/^\+?\d{10,15}$/.test(cleaned)) {
    throw new AppError(
      400,
      'invalid_phone',
      'Enter a valid phone number (e.g. +910000000001).',
    );
  }
  return cleaned;
}

export class AuthService {
  constructor(
    private readonly store: Store,
    private readonly clock: Clock,
    private readonly options: { includeDevCode?: boolean; logMockSms?: boolean } = {},
  ) {}

  requestOtp(rawPhone: unknown): {
    ok: true;
    phone: string;
    expires_in_seconds: number;
    dev_code?: string;
  } {
    const phone = normalizePhone(rawPhone);

    // Auto-provision unknown valid phone numbers starting at ₹0 so testing with any phone works,
    // while the seeded caller (+910000000001) already exists from startup.
    if (!this.store.usersByPhone.has(phone)) {
      const user: User = {
        id: this.store.nextId('user'),
        phone,
        name: 'Caller',
        balance: 0,
      };
      this.store.usersById.set(user.id, user);
      this.store.usersByPhone.set(user.phone, user);
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const expiresAtMs = this.clock.now() + OTP_TTL_MS;
    this.store.otpsByPhone.set(phone, { phone, code, expiresAtMs });

    const expiresInSeconds = Math.floor(OTP_TTL_MS / 1000);
    if (this.options.logMockSms !== false) {
      console.log(`[MOCK SMS] OTP for ${phone}: ${code} (expires in ${expiresInSeconds}s)`);
    }

    const includeDevCode =
      this.options.includeDevCode ?? process.env.NODE_ENV !== 'production';

    return {
      ok: true,
      phone,
      expires_in_seconds: expiresInSeconds,
      ...(includeDevCode ? { dev_code: code } : {}),
    };
  }

  verifyOtp(rawPhone: unknown, rawCode: unknown): {
    token: string;
    user: { id: string; phone: string; name: string; balance: number };
  } {
    const phone = normalizePhone(rawPhone);
    if (typeof rawCode !== 'string' || !/^\d{6}$/.test(rawCode.trim())) {
      throw new AppError(400, 'invalid_otp', 'Enter the 6-digit OTP code.');
    }
    const code = rawCode.trim();

    const record = this.store.otpsByPhone.get(phone);
    if (!record) {
      throw new AppError(401, 'otp_not_found', 'No OTP requested for this phone.');
    }

    if (this.clock.now() > record.expiresAtMs) {
      this.store.otpsByPhone.delete(phone);
      throw new AppError(401, 'otp_expired', 'OTP has expired. Request a new code.');
    }

    if (record.code !== code) {
      throw new AppError(401, 'otp_mismatch', 'Incorrect OTP code.');
    }

    // Consume OTP so it cannot be replayed.
    this.store.otpsByPhone.delete(phone);

    const user = this.store.usersByPhone.get(phone);
    if (!user) {
      throw new AppError(404, 'user_not_found', 'Caller account not found.');
    }

    const token = crypto.randomBytes(24).toString('hex');
    this.store.sessionsByToken.set(token, {
      token,
      userId: user.id,
      createdAtMs: this.clock.now(),
    });

    return {
      token,
      user: {
        id: user.id,
        phone: user.phone,
        name: user.name,
        balance: user.balance,
      },
    };
  }

  authenticateBearer(authHeader: string | undefined): User {
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError(401, 'unauthorized', 'Missing or invalid Authorization header.');
    }
    const token = authHeader.slice('Bearer '.length).trim();
    const session = this.store.sessionsByToken.get(token);
    if (!session) {
      throw new AppError(401, 'unauthorized', 'Session not found or expired.');
    }
    const user = this.store.usersById.get(session.userId);
    if (!user) {
      throw new AppError(401, 'unauthorized', 'User not found.');
    }
    return user;
  }
}
