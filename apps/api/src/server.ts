import http from 'node:http';
import { createApp } from './app.js';

const port = Number(process.env.API_PORT ?? '4000');
const host = '0.0.0.0';

const app = createApp();
const server = http.createServer(app);

server.listen(port, host, () => {
  console.log(
    JSON.stringify({
      level: 'info',
      msg: `CivicConnect API listening on http://${host}:${port}`,
    }),
  );
});

function shutdown(signal: string): void {
  console.log(JSON.stringify({ level: 'info', msg: `Received ${signal}, shutting down...` }));
  server.close((err) => {
    if (err) {
      console.error(JSON.stringify({ level: 'error', msg: 'Error closing HTTP server', err }));
      process.exit(1);
    }
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
