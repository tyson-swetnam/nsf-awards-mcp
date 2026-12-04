#!/usr/bin/env node

/**
 * NSF Awards MCP Server entry point. Serves over stdio by default, or over
 * Streamable HTTP with `--http` or MCP_TRANSPORT=http.
 *
 * serveStdio owns era selection for the connection: a 2026-07-28 client
 * negotiates via server/discover, while a 2025-era client that opens with
 * initialize is pinned to an instance from the same factory, so both are
 * served by identical tool definitions.
 */

import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { startHttpServer } from './http.js';
import { createServer, SERVER_INFO } from './server.js';
import { logger } from './utils/logger.js';

function main(): void {
  const http = process.argv.includes('--http') || process.env.MCP_TRANSPORT === 'http';
  logger.info('Starting NSF Awards MCP server', {
    version: SERVER_INFO.version,
    transport: http ? 'http' : 'stdio'
  });

  if (http) {
    const server = startHttpServer();
    const shutdown = (): void => {
      logger.info('Shutting down');
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 5000).unref();
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  } else {
    serveStdio(() => createServer(), {
      onerror: (error) => logger.error('Server error', { error: error.message })
    });
    process.on('SIGINT', () => process.exit(0));
    process.on('SIGTERM', () => process.exit(0));
  }

  process.on('uncaughtException', (error) => {
    logger.error('Uncaught exception', { error });
    process.exit(1);
  });
  process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled rejection', { reason });
    process.exit(1);
  });
}

// Start only when run directly (resolving symlinks so npm bin links work)
const entryPath = process.argv[1] ? realpathSync(process.argv[1]) : '';
if (entryPath && import.meta.url === pathToFileURL(entryPath).href) {
  main();
}
