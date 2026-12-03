import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import { Clock, systemClock } from './clock.js';
import { AppError } from './errors.js';
import { AuthService } from './services/authService.js';
import { CallService } from './services/callService.js';
import { WalletService } from './services/walletService.js';
import { Store } from './store.js';
import { User } from './types.js';

interface AuthenticatedRequest extends Request {
  user?: User;
}

export interface CreateAppOptions {
  store?: Store;
  clock?: Clock;
  includeDevCode?: boolean;
  logMockSms?: boolean;
}

export function createApp(options: CreateAppOptions = {}) {
  const store = options.store ?? new Store();
  const clock = options.clock ?? systemClock;
  const authService = new AuthService(store, clock, {
    includeDevCode: options.includeDevCode,
    logMockSms: options.logMockSms,
  });
  const walletService = new WalletService(store, clock);
  const callService = new CallService(store, walletService, clock);

  const app = express();
  app.use(cors());
  app.use(express.json());

  const requireAuth = (
    req: AuthenticatedRequest,
    _res: Response,
    next: NextFunction,
  ) => {
    req.user = authService.authenticateBearer(req.header('Authorization'));
    next();
  };

  app.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'pulse-backend' });
  });

  // --- Auth (Mock SMS OTP) ---
  app.post('/auth/otp/request', (req, res) => {
    const result = authService.requestOtp(req.body?.phone);
    res.json(result);
  });

  app.post('/auth/otp/verify', (req, res) => {
    const result = authService.verifyOtp(req.body?.phone, req.body?.code);
    res.json(result);
  });

  // --- Wallet ---
  app.get('/wallet', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json(walletService.getWallet(req.user!));
  });

  app.post('/wallet/topups', requireAuth, (req: AuthenticatedRequest, res) => {
    const result = walletService.topUp(req.user!, req.body?.amount);
    res.status(201).json(result);
  });

  // --- Listeners ---
  app.get('/listeners', requireAuth, (_req, res) => {
    res.json({ listeners: callService.listListeners() });
  });

  // --- Calls & Billing ---
  app.get('/calls/active', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json(callService.getActiveCall(req.user!));
  });

  app.post('/calls', requireAuth, (req: AuthenticatedRequest, res) => {
    const rawKey = req.header('Idempotency-Key') ?? req.body?.client_request_id;
    const clientRequestId =
      typeof rawKey === 'string' && rawKey.trim() ? rawKey.trim() : undefined;

    const result = callService.startCall(
      req.user!,
      req.body?.listener_id,
      clientRequestId,
    );
    res.status(result.created ? 201 : 200).json({
      call: result.call,
      wallet: result.wallet,
    });
  });

  app.post('/calls/:id/heartbeat', requireAuth, (req: AuthenticatedRequest, res) => {
    const result = callService.heartbeat(req.user!, req.params.id);
    res.json(result);
  });

  app.post('/calls/:id/end', requireAuth, (req: AuthenticatedRequest, res) => {
    const result = callService.endCall(req.user!, req.params.id);
    res.json(result);
  });

  // --- Error handler ---
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.status).json({
        error: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      });
      return;
    }
    console.error('[pulse-backend] Unexpected error:', err);
    res.status(500).json({
      error: 'internal_error',
      message: 'Internal server error.',
    });
  });

  return { app, store, authService, walletService, callService };
}
