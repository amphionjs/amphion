/** Session data, as stored: JSON-serializable values by key. */
export type SessionData = Record<string, unknown>

/**
 * Where sessions are kept, like PHP's `SessionHandlerInterface`. A handler is built for each
 * request (see `SessionManager.extend()`), so it may read the request.
 */
export interface SessionHandler {
  /** The data of a session, or `undefined` when it does not exist or has expired. */
  read(id: string): Promise<SessionData | undefined>
  /** Stores the data of a session. */
  write(id: string, data: SessionData): Promise<void>
  /** Deletes a session. */
  destroy(id: string): Promise<void>
  /** Deletes sessions idle for longer than `lifetime` milliseconds. */
  gc(lifetime: number): Promise<void>
}
