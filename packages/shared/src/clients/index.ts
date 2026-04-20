/**
 * Shared HTTP client utilities.
 * Provides a singleton keep-alive fetch agent to enable connection pooling.
 */

import { Agent } from "undici";

let _agent: Agent | undefined;

/**
 * Returns (and lazily creates) a singleton undici Agent with keep-alive
 * connections enabled. Use this for all outbound API requests to avoid
 * connection-setup overhead on every call.
 */
export function getHttpAgent(): Agent {
  if (!_agent) {
    _agent = new Agent({
      keepAliveTimeout: 30_000,
      keepAliveMaxTimeout: 60_000,
      connections: 10,
    });
  }
  return _agent;
}

/**
 * Destroys the shared HTTP agent, closing all idle connections.
 * Call this during process / session teardown.
 */
export async function destroyHttpAgent(): Promise<void> {
  if (_agent) {
    await _agent.destroy();
    _agent = undefined;
  }
}
