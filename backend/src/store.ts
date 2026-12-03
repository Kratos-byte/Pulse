import { Call, LedgerEntry, Listener, OtpRecord, Session, User } from './types.js';

export const SEEDED_CALLER_PHONE = '+910000000001';
export const SEEDED_LISTENER_ID = 'listener_asha';

export class Store {
  readonly usersById = new Map<string, User>();
  readonly usersByPhone = new Map<string, User>();
  readonly listenersById = new Map<string, Listener>();
  readonly otpsByPhone = new Map<string, OtpRecord>();
  readonly sessionsByToken = new Map<string, Session>();
  readonly callsById = new Map<string, Call>();
  readonly callsByRequestKey = new Map<string, string>(); // `${userId}:${clientRequestId}` -> callId
  readonly billedMinuteKeys = new Set<string>(); // `${callId}:minute:${minuteIndex}`
  readonly ledger: LedgerEntry[] = [];

  private idCounter = 1;

  constructor() {
    this.seed();
  }

  nextId(prefix: string): string {
    return `${prefix}_${this.idCounter++}`;
  }

  seed(): void {
    const caller: User = {
      id: 'user_caller_1',
      phone: SEEDED_CALLER_PHONE,
      name: 'Devang Rana',
      balance: 0,
    };
    this.usersById.set(caller.id, caller);
    this.usersByPhone.set(caller.phone, caller);

    const listener: Listener = {
      id: SEEDED_LISTENER_ID,
      name: 'Asha',
      bio: 'Friendly listener — always ready for a quick chat',
      ratePerMinute: 1,
      status: 'available',
    };
    this.listenersById.set(listener.id, listener);
  }

  findActiveCallForCaller(userId: string): Call | undefined {
    for (const call of this.callsById.values()) {
      if (call.callerId === userId && call.status === 'active') {
        return call;
      }
    }
    return undefined;
  }

  getLedgerForUser(userId: string, limit = 20): LedgerEntry[] {
    return this.ledger
      .filter((entry) => entry.userId === userId)
      .slice(-limit)
      .reverse();
  }
}
