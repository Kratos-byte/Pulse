import { createApp } from './app.js';
import { SEEDED_CALLER_PHONE, SEEDED_LISTENER_ID } from './store.js';

const PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? '0.0.0.0';

const { app } = createApp();

app.listen(PORT, HOST, () => {
  console.log(`Pulse backend listening on http://${HOST}:${PORT}`);
  console.log(`Seeded caller: ${SEEDED_CALLER_PHONE} (balance: ₹0)`);
  console.log(`Seeded listener: Asha (${SEEDED_LISTENER_ID}, ₹1/min)`);
});
