import { Exception, type ExceptionOptions } from '@amphion/core'

/** `DB.connection('name')` names a connection that `config/database.ts` does not define. */
export class ConnectionNotConfiguredException extends Exception {
  static override code: string | undefined = 'E_DB_CONNECTION_NOT_CONFIGURED'
  static override help: string | undefined =
    'Add it under connections in config/database.ts, or check DB_CONNECTION in .env.'
}

/** The database layer is used before `DatabaseServiceProvider` is registered. */
export class DatabaseNotRegisteredException extends Exception {
  static override code: string | undefined = 'E_DATABASE_NOT_REGISTERED'
  static override help: string | undefined =
    'Add DatabaseServiceProvider to bootstrap/providers.ts.'
}

/** Options of a {@link QueryException}. */
export interface QueryExceptionOptions extends ExceptionOptions {
  /** The SQL, with `?` placeholders. */
  sql?: string
  /** The connection's name. */
  connection?: string
  /** The driver's own error code, such as `23505` (PostgreSQL) or `ER_DUP_ENTRY` (MySQL). */
  driverCode?: string | undefined
}

/**
 * A query failed in the database, like Laravel's `QueryException`. The message has the driver's
 * error and the SQL with placeholders. Amphion never adds the binding values, because they may
 * hold personal data or secrets (the driver's own message may still quote one, as MySQL's
 * "Duplicate entry" does). `cause` keeps the driver's original error.
 */
export class QueryException extends Exception {
  static override code: string | undefined = 'E_QUERY'

  /** The SQL, with `?` placeholders. */
  readonly sql: string
  /** The connection's name. */
  readonly connectionName: string
  /** The driver's own error code. */
  readonly driverCode: string | undefined

  constructor(message?: string, options: QueryExceptionOptions = {}) {
    super(message, options)
    this.sql = options.sql ?? ''
    this.connectionName = options.connection ?? ''
    this.driverCode = options.driverCode
  }
}

/** An insert or update broke a unique index, like Laravel's `UniqueConstraintViolationException`. */
export class UniqueConstraintViolationException extends QueryException {
  static override code: string | undefined = 'E_UNIQUE_VIOLATION'
}

/** `firstOrFail()` / `sole()` found no row. A 404 when it reaches the HTTP layer. */
export class RecordNotFoundException extends Exception {
  static override status = 404
  static override code: string | undefined = 'E_RECORD_NOT_FOUND'
}

/** `sole()` found more than one row. */
export class MultipleRecordsFoundException extends Exception {
  static override code: string | undefined = 'E_MULTIPLE_RECORDS_FOUND'
}

/** A query builder method was used in a way the builder cannot run. */
export class InvalidQueryException extends Exception {
  static override code: string | undefined = 'E_INVALID_QUERY'
}

/** A migration file is invalid or missing. */
export class MigrationException extends Exception {
  static override code: string | undefined = 'E_MIGRATION'
}

/** Another process holds the migration lock. */
export class MigrationLockedException extends Exception {
  static override code: string | undefined = 'E_MIGRATION_LOCKED'
  static override help: string | undefined =
    'Another deploy is migrating this database. Wait for it to finish, then try again.'
}
