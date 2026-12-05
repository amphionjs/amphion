import type { SessionData, SessionHandler } from './handler.ts'

interface Entry {
  json: string
  touchedAt: number
}

/**
 * Keeps sessions in this process's memory, like Laravel's `array` driver. For tests and local
 * experiments: sessions are lost on restart and not shared between processes.
 */
export class MemorySessionHandler implements SessionHandler {
  readonly #sessions: Map<string, Entry>
  readonly #lifetime: number

  constructor(lifetime: number, sessions: Map<string, Entry> = new Map()) {
    this.#lifetime = lifetime
    this.#sessions = sessions
  }

  async read(id: string): Promise<SessionData | undefined> {
    const entry = this.#sessions.get(id)
    if (entry === undefined) return undefined
    if (entry.touchedAt <= Date.now() - this.#lifetime) {
      this.#sessions.delete(id)
      return undefined
    }
    // Stored as JSON, so the request cannot change the stored copy without saving.
    return JSON.parse(entry.json) as SessionData
  }

  async write(id: string, data: SessionData): Promise<void> {
    this.#sessions.set(id, { json: JSON.stringify(data), touchedAt: Date.now() })
  }

  async destroy(id: string): Promise<void> {
    this.#sessions.delete(id)
  }

  async gc(lifetime: number): Promise<void> {
    const limit = Date.now() - lifetime
    for (const [id, entry] of this.#sessions) {
      if (entry.touchedAt <= limit) this.#sessions.delete(id)
    }
  }
}
