import { Clock } from '../clock.js';
import { AppError } from '../errors.js';
import { Store } from '../store.js';
import { LedgerEntry, User } from '../types.js';

const MAX_TOPUP_AMOUNT = 10_000;

export class WalletService {
  constructor(
    private readonly store: Store,
    private readonly clock: Clock,
  ) {}

  getWallet(user: User) {
    return {
      balance: user.balance,
      currency: 'INR' as const,
      symbol: '₹' as const,
      transactions: this.store.getLedgerForUser(user.id).map((entry) => ({
        id: entry.id,
        type: entry.type,
        amount: entry.amount,
        balance_after: entry.balanceAfter,
        description: entry.description,
        call_id: entry.callId ?? null,
        created_at: new Date(entry.createdAtMs).toISOString(),
      })),
    };
  }

  topUp(user: User, rawAmount: unknown) {
    if (
      typeof rawAmount !== 'number' ||
      !Number.isInteger(rawAmount) ||
      rawAmount <= 0 ||
      rawAmount > MAX_TOPUP_AMOUNT
    ) {
      throw new AppError(
        400,
        'invalid_amount',
        `Top-up amount must be a positive integer between ₹1 and ₹${MAX_TOPUP_AMOUNT}.`,
      );
    }

    user.balance += rawAmount;
    const entry: LedgerEntry = {
      id: this.store.nextId('txn'),
      userId: user.id,
      type: 'topup',
      amount: rawAmount,
      balanceAfter: user.balance,
      description: `Mock wallet top-up (+₹${rawAmount})`,
      createdAtMs: this.clock.now(),
    };
    this.store.ledger.push(entry);

    return {
      balance: user.balance,
      credited: rawAmount,
      currency: 'INR' as const,
      symbol: '₹' as const,
      transaction: {
        id: entry.id,
        type: entry.type,
        amount: entry.amount,
        balance_after: entry.balanceAfter,
        description: entry.description,
        created_at: new Date(entry.createdAtMs).toISOString(),
      },
    };
  }

  debitForCallMinute(
    user: User,
    amount: number,
    callId: string,
    minuteIndex: number,
    listenerName: string,
    nowMs: number,
  ): LedgerEntry {
    if (user.balance < amount) {
      throw new AppError(402, 'insufficient_balance', 'Insufficient wallet balance.', {
        balance: user.balance,
      });
    }

    const idempotencyKey = `${callId}:minute:${minuteIndex}`;
    user.balance -= amount;

    const entry: LedgerEntry = {
      id: this.store.nextId('txn'),
      userId: user.id,
      type: 'call_debit',
      amount: -amount,
      balanceAfter: user.balance,
      description: `Call with ${listenerName} — minute ${minuteIndex}`,
      callId,
      idempotencyKey,
      createdAtMs: nowMs,
    };
    this.store.ledger.push(entry);
    return entry;
  }
}
