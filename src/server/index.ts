import dotenv from 'dotenv';
import { createApp } from './app.js';
import { loadConfig } from './config.js';

dotenv.config({ quiet: true });

let bundle: ReturnType<typeof createApp>;
try {
  const config = loadConfig();
  bundle = createApp({ config });
} catch (error) {
  console.error(
    JSON.stringify({
      time: new Date().toISOString(),
      level: 'error',
      type: 'startup_failed',
      message: error instanceof Error ? error.message : 'unknown error',
    }),
  );
  process.exit(1);
}

const { config } = bundle;
const server = bundle.app.listen(config.port, config.host, () => {
  const base = `http://${config.host}:${config.port}`;
  console.log('CodeGlow · AI coding assistant + direct-sold ad server is running');
  console.log(`  Chat workspace:    ${base}/`);
  console.log(`  Advertise:         ${base}/advertise`);
  console.log(`  Admin console:     ${base}/admin`);
  console.log(`  Privacy settings:  ${base}/privacy-settings`);
  console.log(`  Privacy policy:    ${base}/privacy`);
  console.log(`  Terms of service:  ${base}/terms`);
  console.log(`  Health check:      ${base}/api/health`);
  console.log(`  Data file:         ${config.dbPath}`);
  console.log(`  Environment:       ${config.nodeEnv}`);
  console.log(`  LLM provider:      ${config.llm.provider} (${config.llm.model})`);
  console.log('  Admin token:       see ADMIN_TOKEN environment variable (not printed)');
});

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${config.port} is already in use. Stop the other process or set the PORT environment variable.`);
  } else {
    console.error(`Failed to start server: ${error.message}`);
  }
  bundle.close();
  process.exitCode = 1;
});

let shuttingDown = false;
function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\nReceived ${signal}; shutting down gracefully…`);
  const forceTimer = setTimeout(() => {
    try {
      server.closeAllConnections?.();
    } catch {
      // ignore
    }
    bundle.close();
    process.exit(0);
  }, 5000);
  forceTimer.unref();
  server.close(() => {
    clearTimeout(forceTimer);
    bundle.close();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => {
  console.error(
    JSON.stringify({
      time: new Date().toISOString(),
      level: 'error',
      type: 'unhandled_rejection',
      message: reason instanceof Error ? reason.message.slice(0, 200) : 'unknown',
    }),
  );
});
