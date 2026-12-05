/**
 * Streamable HTTP transport: serves MCP on /mcp (both protocol eras, via the
 * SDK's createMcpHandler) and a health check on /health.
 */

import { createServer as createHttpServer, type Server } from 'node:http';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { hostHeaderValidation, originValidation, toNodeHandler } from '@modelcontextprotocol/node';
import { createServer } from './server.js';
import { logger } from './utils/logger.js';
import { VERSION } from './version.js';

export interface HttpOptions {
  host: string;
  port: number;
  /** Allowed Host header names; empty disables the check */
  allowedHosts: string[];
  /** Allowed Origin hostnames for browser clients */
  allowedOrigins: string[];
}

const LOCALHOST = ['localhost', '127.0.0.1', '[::1]'];

function list(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Options from HOST, PORT, MCP_ALLOWED_HOSTS and MCP_ALLOWED_ORIGINS. Binding
 * to loopback (the default) enables DNS-rebinding protection for localhost;
 * binding elsewhere without MCP_ALLOWED_HOSTS disables the Host check (put
 * the server behind a proxy that sets the public host).
 */
export function httpOptionsFromEnv(env: NodeJS.ProcessEnv = process.env): HttpOptions {
  const host = env.HOST || '127.0.0.1';
  const port = Number(env.PORT || 3000);
  const loopback = LOCALHOST.includes(host) || host === '::1';
  const allowedHosts = list(env.MCP_ALLOWED_HOSTS);
  const allowedOrigins = list(env.MCP_ALLOWED_ORIGINS);
  return {
    host,
    port: Number.isInteger(port) && port > 0 ? port : 3000,
    allowedHosts: allowedHosts.length > 0 ? allowedHosts : loopback ? LOCALHOST : [],
    allowedOrigins: allowedOrigins.length > 0 ? allowedOrigins : LOCALHOST
  };
}

/** Build the HTTP server (not yet listening) */
export function createHttpApp(options: HttpOptions): Server {
  const mcp = createMcpHandler(() => createServer(), {
    onerror: (error) => logger.error('MCP HTTP error', { error: error.message })
  });
  const handleMcp = toNodeHandler(mcp, {
    onerror: (error) => logger.error('MCP HTTP adapter error', { error: error.message })
  });
  const validateHost =
    options.allowedHosts.length > 0 ? hostHeaderValidation(options.allowedHosts) : () => true;
  const validateOrigin = originValidation(options.allowedOrigins);

  return createHttpServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;

    if (path === '/health') {
      res.writeHead(req.method === 'GET' ? 200 : 405, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', version: VERSION }));
      return;
    }

    if (path !== '/mcp') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found; the MCP endpoint is /mcp' }));
      return;
    }

    if (!validateHost(req, res) || !validateOrigin(req, res)) {
      return;
    }
    void handleMcp(req, res);
  });
}

/** Start serving over HTTP */
export function startHttpServer(options: HttpOptions = httpOptionsFromEnv()): Server {
  const server = createHttpApp(options);
  server.listen(options.port, options.host, () => {
    logger.info('NSF Awards MCP server listening', {
      url: `http://${options.host}:${options.port}/mcp`,
      hostCheck: options.allowedHosts.length > 0 ? options.allowedHosts : 'disabled'
    });
  });
  return server;
}
