/**
 * @amphion/database: the database layer of the Amphion framework. Connections (PostgreSQL,
 * MySQL, SQLite), Laravel's query builder, transactions that follow the code through
 * AsyncLocalStorage, the schema builder, migrations, seeders and pagination. SQL is compiled by
 * Knex, behind Amphion's own API.
 */

export {
  type ConnectionConfig,
  type DatabaseConfig,
  type DatabaseDriver,
  defineDatabaseConfig,
  type HostConfig,
  type PoolConfig,
  type ServerConnectionConfig,
  type SqliteConnectionConfig,
} from './config.ts'
export { Connection, type QueryExecuted, type QueryListener } from './connection.ts'
export {
  ConnectionNotConfiguredException,
  DatabaseNotRegisteredException,
  InvalidQueryException,
  MigrationException,
  MigrationLockedException,
  MultipleRecordsFoundException,
  QueryException,
  type QueryExceptionOptions,
  RecordNotFoundException,
  UniqueConstraintViolationException,
} from './errors.ts'
export { DB, databaseManager, Schema, type SchemaFacade } from './facade.ts'
export { DatabaseManager } from './manager.ts'
export { Migration, type MigrationInstance } from './migrations/migration.ts'
export {
  type MigrationFile,
  type MigrationResult,
  type MigrationStatus,
  Migrator,
  type MigratorOptions,
} from './migrations/migrator.ts'
export {
  Cursor,
  CursorPaginator,
  type CursorPaginatorOptions,
} from './pagination/cursor-paginator.ts'
export {
  AbstractPaginator,
  LengthAwarePaginator,
  type PaginationLink,
  Paginator,
  type PaginatorOptions,
  resolveCurrentPage,
} from './pagination/paginator.ts'
export {
  DatabasePresenceVerifier,
  PRESENCE_VERIFIER_KEY,
  type PresenceLookup,
} from './presence-verifier.ts'
export { DatabaseServiceProvider, DEFAULT_DATABASE_CONFIG } from './provider.ts'
export {
  type AnyQueryBuilder,
  type ClauseKind,
  type Column,
  JoinClause,
  type Operator,
  QueryBuilder,
  type QueryClause,
  type Row,
  type WhereCallback,
} from './query/builder.ts'
export { Expression, raw } from './query/expression.ts'
export { formatDateTime, normalizeValue } from './query/values.ts'
export { DatabaseRateLimiterStore, type RateLimitRow } from './rate-limiter-store.ts'
export {
  Blueprint,
  ColumnDefinition,
  ForeignIdColumnDefinition,
  ForeignKeyDefinition,
} from './schema/blueprint.ts'
export { SchemaBuilder } from './schema/builder.ts'
export { runSeeder, Seeder, type SeederClass, type SeederReporter } from './seeders/seeder.ts'
