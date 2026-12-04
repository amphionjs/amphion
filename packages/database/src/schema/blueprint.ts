import { Str } from '@amphion/core'
import type { Knex } from 'knex'
import type { DatabaseDriver } from '../config.ts'
import { Expression } from '../query/expression.ts'

type ColumnType =
  | { kind: 'increments'; big: boolean }
  | { kind: 'string'; length: number }
  | { kind: 'char'; length: number }
  | { kind: 'text'; size: 'text' | 'mediumtext' | 'longtext' }
  | { kind: 'integer'; size: 'tiny' | 'small' | 'medium' | 'int' | 'big' }
  | { kind: 'boolean' }
  | { kind: 'decimal'; precision: number; scale: number }
  | { kind: 'float'; precision: number }
  | { kind: 'double' }
  | { kind: 'date' }
  | { kind: 'dateTime'; precision: number; tz: boolean }
  | { kind: 'timestamp'; precision: number; tz: boolean }
  | { kind: 'time'; precision: number }
  | { kind: 'year' }
  | { kind: 'json'; binary: boolean }
  | { kind: 'uuid' }
  | { kind: 'enum'; values: readonly string[] }
  | { kind: 'binary' }

interface Modifiers {
  nullable?: boolean
  default?: unknown
  hasDefault?: boolean
  useCurrent?: boolean
  useCurrentOnUpdate?: boolean
  unsigned?: boolean
  unique?: string | true
  index?: string | true
  primary?: boolean
  comment?: string
  after?: string
  first?: boolean
  change?: boolean
}

/**
 * One column in a {@link Blueprint}. Each modifier returns the column, so they chain:
 * `table.string('email').nullable().unique()`.
 */
export class ColumnDefinition {
  readonly name: string
  /** @internal */
  readonly type: ColumnType
  /** @internal */
  readonly modifiers: Modifiers = {}

  constructor(name: string, type: ColumnType) {
    this.name = name
    this.type = type
  }

  /** Allows `null`. */
  nullable(value = true): this {
    this.modifiers.nullable = value
    return this
  }

  /** The default value. Raw SQL is allowed: `.default(DB.raw('CURRENT_TIMESTAMP'))`. */
  default(value: unknown): this {
    this.modifiers.default = value
    this.modifiers.hasDefault = true
    return this
  }

  /** Defaults to the current timestamp. */
  useCurrent(): this {
    this.modifiers.useCurrent = true
    return this
  }

  /** Sets the column to the current timestamp on every update (MySQL only). */
  useCurrentOnUpdate(): this {
    this.modifiers.useCurrentOnUpdate = true
    return this
  }

  /** No negative numbers (MySQL). */
  unsigned(): this {
    this.modifiers.unsigned = true
    return this
  }

  /** Adds a unique index on this column. */
  unique(name?: string): this {
    this.modifiers.unique = name ?? true
    return this
  }

  /** Adds an index on this column. */
  index(name?: string): this {
    this.modifiers.index = name ?? true
    return this
  }

  /** Makes this column the primary key. */
  primary(): this {
    this.modifiers.primary = true
    return this
  }

  /** A comment on the column (PostgreSQL and MySQL). */
  comment(text: string): this {
    this.modifiers.comment = text
    return this
  }

  /** Places the column after another (MySQL). */
  after(column: string): this {
    this.modifiers.after = column
    return this
  }

  /** Places the column first (MySQL). */
  first(): this {
    this.modifiers.first = true
    return this
  }

  /** Changes an existing column instead of adding one, inside `Schema.table()`. */
  change(): this {
    this.modifiers.change = true
    return this
  }
}

/** A foreign key: `table.foreign('user_id').references('id').on('users').cascadeOnDelete()`. */
export class ForeignKeyDefinition {
  /** @internal */
  readonly columns: string[]
  /** @internal */
  referenced: { columns: string[]; table: string | undefined } = {
    columns: ['id'],
    table: undefined,
  }
  /** @internal */
  actions: { onDelete?: string; onUpdate?: string } = {}
  /** @internal */
  keyName: string | undefined

  constructor(columns: string[], name?: string) {
    this.columns = columns
    this.keyName = name
  }

  /** The referenced column(s). */
  references(columns: string | readonly string[]): this {
    this.referenced.columns = typeof columns === 'string' ? [columns] : [...columns]
    return this
  }

  /** The referenced table. */
  on(table: string): this {
    this.referenced.table = table
    return this
  }

  onDelete(action: 'cascade' | 'restrict' | 'set null' | 'no action'): this {
    this.actions.onDelete = action
    return this
  }

  onUpdate(action: 'cascade' | 'restrict' | 'set null' | 'no action'): this {
    this.actions.onUpdate = action
    return this
  }

  cascadeOnDelete(): this {
    return this.onDelete('cascade')
  }

  restrictOnDelete(): this {
    return this.onDelete('restrict')
  }

  nullOnDelete(): this {
    return this.onDelete('set null')
  }

  noActionOnDelete(): this {
    return this.onDelete('no action')
  }

  cascadeOnUpdate(): this {
    return this.onUpdate('cascade')
  }

  restrictOnUpdate(): this {
    return this.onUpdate('restrict')
  }
}

/**
 * A `foreignId('user_id')` column. `constrained()` adds the foreign key, guessing the table from
 * the column name (`user_id` → `users`), as Laravel does.
 */
export class ForeignIdColumnDefinition extends ColumnDefinition {
  readonly #blueprint: Blueprint
  #foreign: ForeignKeyDefinition | undefined

  constructor(blueprint: Blueprint, name: string, type: ColumnType) {
    super(name, type)
    this.#blueprint = blueprint
  }

  /** Adds a foreign key to `table` (guessed from the column name when left out). */
  constrained(table?: string, column = 'id', indexName?: string): this {
    const guessed = table ?? Str.plural(this.name.replace(/_(id|uuid|ulid)$/, ''))
    this.#foreign = this.#blueprint.foreign(this.name, indexName).references(column).on(guessed)
    return this
  }

  /** Adds a foreign key to `column` on a table set with `.on()`. */
  references(column: string): this {
    this.#foreign = this.#blueprint.foreign(this.name).references(column)
    return this
  }

  on(table: string): this {
    this.#foreignKey().on(table)
    return this
  }

  cascadeOnDelete(): this {
    this.#foreignKey().cascadeOnDelete()
    return this
  }

  restrictOnDelete(): this {
    this.#foreignKey().restrictOnDelete()
    return this
  }

  nullOnDelete(): this {
    this.#foreignKey().nullOnDelete()
    return this
  }

  noActionOnDelete(): this {
    this.#foreignKey().noActionOnDelete()
    return this
  }

  cascadeOnUpdate(): this {
    this.#foreignKey().cascadeOnUpdate()
    return this
  }

  #foreignKey(): ForeignKeyDefinition {
    this.#foreign ??= this.#blueprint.foreign(this.name).references('id')
    return this.#foreign
  }
}

type Command =
  | { kind: 'index' | 'unique' | 'primary'; columns: string[]; name: string | undefined }
  | { kind: 'dropColumn'; columns: string[] }
  | { kind: 'renameColumn'; from: string; to: string }
  | {
      kind: 'dropIndex' | 'dropUnique' | 'dropPrimary' | 'dropForeign'
      columns: string[]
      name: string | undefined
    }

/**
 * The definition of a table in `Schema.create()` / `Schema.table()`, like Laravel's Blueprint:
 *
 * ```ts
 * await Schema.create('posts', (table) => {
 *   table.id()
 *   table.foreignId('user_id').constrained().cascadeOnDelete()
 *   table.string('title')
 *   table.text('body')
 *   table.timestamp('published_at').nullable()
 *   table.timestamps()
 * })
 * ```
 */
export class Blueprint {
  readonly table: string
  readonly driver: DatabaseDriver
  /** @internal */
  readonly columns: ColumnDefinition[] = []
  /** @internal */
  readonly commands: Command[] = []
  /** @internal */
  readonly foreignKeys: ForeignKeyDefinition[] = []

  constructor(table: string, driver: DatabaseDriver) {
    this.table = table
    this.driver = driver
  }

  #add<C extends ColumnDefinition>(column: C): C {
    this.columns.push(column)
    return column
  }

  #column(name: string, type: ColumnType): ColumnDefinition {
    return this.#add(new ColumnDefinition(name, type))
  }

  // Keys -----------------------------------------------------------------------------------

  /** An auto-incrementing `bigint` primary key named `id`. */
  id(name = 'id'): ColumnDefinition {
    return this.bigIncrements(name)
  }

  /** An auto-incrementing `int` primary key. */
  increments(name: string): ColumnDefinition {
    return this.#column(name, { kind: 'increments', big: false })
  }

  /** An auto-incrementing `bigint` primary key. */
  bigIncrements(name: string): ColumnDefinition {
    return this.#column(name, { kind: 'increments', big: true })
  }

  /** An unsigned `bigint` for a foreign key: `foreignId('user_id').constrained()`. */
  foreignId(name: string): ForeignIdColumnDefinition {
    return this.#add(
      new ForeignIdColumnDefinition(this, name, { kind: 'integer', size: 'big' }),
    ).unsigned()
  }

  /** A UUID column for a foreign key. */
  foreignUuid(name: string): ForeignIdColumnDefinition {
    return this.#add(new ForeignIdColumnDefinition(this, name, { kind: 'uuid' }))
  }

  /** A ULID column for a foreign key. */
  foreignUlid(name: string): ForeignIdColumnDefinition {
    return this.#add(new ForeignIdColumnDefinition(this, name, { kind: 'char', length: 26 }))
  }

  // Columns --------------------------------------------------------------------------------

  string(name: string, length = 255): ColumnDefinition {
    return this.#column(name, { kind: 'string', length })
  }

  char(name: string, length = 255): ColumnDefinition {
    return this.#column(name, { kind: 'char', length })
  }

  text(name: string): ColumnDefinition {
    return this.#column(name, { kind: 'text', size: 'text' })
  }

  mediumText(name: string): ColumnDefinition {
    return this.#column(name, { kind: 'text', size: 'mediumtext' })
  }

  longText(name: string): ColumnDefinition {
    return this.#column(name, { kind: 'text', size: 'longtext' })
  }

  integer(name: string): ColumnDefinition {
    return this.#column(name, { kind: 'integer', size: 'int' })
  }

  tinyInteger(name: string): ColumnDefinition {
    return this.#column(name, { kind: 'integer', size: 'tiny' })
  }

  smallInteger(name: string): ColumnDefinition {
    return this.#column(name, { kind: 'integer', size: 'small' })
  }

  mediumInteger(name: string): ColumnDefinition {
    return this.#column(name, { kind: 'integer', size: 'medium' })
  }

  bigInteger(name: string): ColumnDefinition {
    return this.#column(name, { kind: 'integer', size: 'big' })
  }

  unsignedInteger(name: string): ColumnDefinition {
    return this.integer(name).unsigned()
  }

  unsignedTinyInteger(name: string): ColumnDefinition {
    return this.tinyInteger(name).unsigned()
  }

  unsignedSmallInteger(name: string): ColumnDefinition {
    return this.smallInteger(name).unsigned()
  }

  unsignedBigInteger(name: string): ColumnDefinition {
    return this.bigInteger(name).unsigned()
  }

  boolean(name: string): ColumnDefinition {
    return this.#column(name, { kind: 'boolean' })
  }

  /** An exact number: `decimal('price', 8, 2)`. Drivers return it as a string. */
  decimal(name: string, precision = 8, scale = 2): ColumnDefinition {
    return this.#column(name, { kind: 'decimal', precision, scale })
  }

  float(name: string, precision = 53): ColumnDefinition {
    return this.#column(name, { kind: 'float', precision })
  }

  double(name: string): ColumnDefinition {
    return this.#column(name, { kind: 'double' })
  }

  date(name: string): ColumnDefinition {
    return this.#column(name, { kind: 'date' })
  }

  dateTime(name: string, precision = 0): ColumnDefinition {
    return this.#column(name, { kind: 'dateTime', precision, tz: false })
  }

  dateTimeTz(name: string, precision = 0): ColumnDefinition {
    return this.#column(name, { kind: 'dateTime', precision, tz: true })
  }

  time(name: string, precision = 0): ColumnDefinition {
    return this.#column(name, { kind: 'time', precision })
  }

  timestamp(name: string, precision = 0): ColumnDefinition {
    return this.#column(name, { kind: 'timestamp', precision, tz: false })
  }

  timestampTz(name: string, precision = 0): ColumnDefinition {
    return this.#column(name, { kind: 'timestamp', precision, tz: true })
  }

  /** Nullable `created_at` and `updated_at` timestamps, filled in by the ORM. */
  timestamps(precision = 0): void {
    this.timestamp('created_at', precision).nullable()
    this.timestamp('updated_at', precision).nullable()
  }

  /** Like {@link timestamps}, with time zones. */
  timestampsTz(precision = 0): void {
    this.timestampTz('created_at', precision).nullable()
    this.timestampTz('updated_at', precision).nullable()
  }

  /** A nullable `deleted_at` timestamp, for the ORM's soft deletes. */
  softDeletes(column = 'deleted_at', precision = 0): ColumnDefinition {
    return this.timestamp(column, precision).nullable()
  }

  softDeletesTz(column = 'deleted_at', precision = 0): ColumnDefinition {
    return this.timestampTz(column, precision).nullable()
  }

  year(name: string): ColumnDefinition {
    return this.#column(name, { kind: 'year' })
  }

  /** A JSON column (`jsonb` on PostgreSQL is available with {@link jsonb}). */
  json(name: string): ColumnDefinition {
    return this.#column(name, { kind: 'json', binary: false })
  }

  jsonb(name: string): ColumnDefinition {
    return this.#column(name, { kind: 'json', binary: true })
  }

  uuid(name = 'uuid'): ColumnDefinition {
    return this.#column(name, { kind: 'uuid' })
  }

  ulid(name = 'ulid'): ColumnDefinition {
    return this.char(name, 26)
  }

  enum(name: string, values: readonly string[]): ColumnDefinition {
    return this.#column(name, { kind: 'enum', values: [...values] })
  }

  binary(name: string): ColumnDefinition {
    return this.#column(name, { kind: 'binary' })
  }

  /** A nullable `remember_token` column for "remember me" logins. */
  rememberToken(): ColumnDefinition {
    return this.string('remember_token', 100).nullable()
  }

  /** `{name}_type` and `{name}_id` columns for a polymorphic relation, with an index. */
  morphs(name: string, indexName?: string): void {
    this.string(`${name}_type`)
    this.unsignedBigInteger(`${name}_id`)
    this.index([`${name}_type`, `${name}_id`], indexName)
  }

  nullableMorphs(name: string, indexName?: string): void {
    this.string(`${name}_type`).nullable()
    this.unsignedBigInteger(`${name}_id`).nullable()
    this.index([`${name}_type`, `${name}_id`], indexName)
  }

  uuidMorphs(name: string, indexName?: string): void {
    this.string(`${name}_type`)
    this.uuid(`${name}_id`)
    this.index([`${name}_type`, `${name}_id`], indexName)
  }

  // Indexes and keys ---------------------------------------------------------------------------

  index(columns: string | readonly string[], name?: string): void {
    this.commands.push({ kind: 'index', columns: list(columns), name })
  }

  unique(columns: string | readonly string[], name?: string): void {
    this.commands.push({ kind: 'unique', columns: list(columns), name })
  }

  primary(columns: string | readonly string[], name?: string): void {
    this.commands.push({ kind: 'primary', columns: list(columns), name })
  }

  /** A foreign key on existing columns. */
  foreign(columns: string | readonly string[], name?: string): ForeignKeyDefinition {
    const key = new ForeignKeyDefinition(list(columns), name)
    this.foreignKeys.push(key)
    return key
  }

  // Changing a table ----------------------------------------------------------------------

  dropColumn(...columns: (string | readonly string[])[]): void {
    this.commands.push({ kind: 'dropColumn', columns: columns.flat() })
  }

  renameColumn(from: string, to: string): void {
    this.commands.push({ kind: 'renameColumn', from, to })
  }

  /** Drops an index by name, or by its columns. */
  dropIndex(index: string | readonly string[]): void {
    this.commands.push(dropCommand('dropIndex', index))
  }

  dropUnique(index: string | readonly string[]): void {
    this.commands.push(dropCommand('dropUnique', index))
  }

  dropPrimary(index?: string): void {
    this.commands.push({ kind: 'dropPrimary', columns: [], name: index })
  }

  /** Drops a foreign key by name, or by its columns. */
  dropForeign(index: string | readonly string[]): void {
    this.commands.push(dropCommand('dropForeign', index))
  }

  /** Drops the foreign key and the column of a `foreignId()`. */
  dropConstrainedForeignId(column: string): void {
    this.dropForeign([column])
    this.dropColumn(column)
  }

  dropTimestamps(): void {
    this.dropColumn('created_at', 'updated_at')
  }

  dropSoftDeletes(column = 'deleted_at'): void {
    this.dropColumn(column)
  }

  dropRememberToken(): void {
    this.dropColumn('remember_token')
  }

  dropMorphs(name: string): void {
    this.dropIndex([`${name}_type`, `${name}_id`])
    this.dropColumn(`${name}_type`, `${name}_id`)
  }

  // Compiling ------------------------------------------------------------------------------

  /** @internal Applies the definition to a Knex table builder. */
  apply(
    table: Knex.CreateTableBuilder | Knex.AlterTableBuilder,
    exec: { raw(sql: string): Knex.Raw; fn: Knex.FunctionHelper },
  ): void {
    for (const command of this.commands) {
      if (command.kind === 'renameColumn') table.renameColumn(command.from, command.to)
    }
    for (const column of this.columns) this.#applyColumn(table, column, exec)
    for (const command of this.commands) {
      switch (command.kind) {
        case 'index':
          table.index(command.columns, command.name)
          break
        case 'unique':
          table.unique(
            command.columns,
            command.name === undefined ? undefined : { indexName: command.name },
          )
          break
        case 'primary':
          table.primary(
            command.columns,
            command.name === undefined ? undefined : { constraintName: command.name },
          )
          break
        case 'dropColumn':
          table.dropColumns(...command.columns)
          break
        case 'dropIndex':
          table.dropIndex(command.columns, command.name)
          break
        case 'dropUnique':
          table.dropUnique(command.columns, command.name)
          break
        case 'dropPrimary':
          table.dropPrimary(command.name)
          break
        case 'dropForeign':
          table.dropForeign(command.columns, command.name)
          break
        default:
          break
      }
    }
    for (const key of this.foreignKeys) {
      if (key.referenced.table === undefined) continue
      let builder = table
        .foreign(key.columns, key.keyName)
        .references(key.referenced.columns)
        .inTable(key.referenced.table) as Knex.ReferencingColumnBuilder
      if (key.actions.onDelete) builder = builder.onDelete(key.actions.onDelete) as never
      if (key.actions.onUpdate) builder.onUpdate(key.actions.onUpdate)
    }
  }

  #applyColumn(
    table: Knex.CreateTableBuilder | Knex.AlterTableBuilder,
    column: ColumnDefinition,
    exec: { raw(sql: string): Knex.Raw; fn: Knex.FunctionHelper },
  ): void {
    const { name, type, modifiers } = column
    let builder: Knex.ColumnBuilder
    switch (type.kind) {
      case 'increments':
        builder = type.big ? table.bigIncrements(name) : table.increments(name)
        break
      case 'string':
        builder = table.string(name, type.length)
        break
      case 'char':
        builder =
          this.driver === 'sqlite'
            ? table.string(name, type.length)
            : table.specificType(name, `char(${type.length})`)
        break
      case 'text':
        builder = table.text(name, this.driver === 'mysql' ? type.size : undefined)
        break
      case 'integer':
        builder =
          type.size === 'big'
            ? table.bigInteger(name)
            : type.size === 'tiny'
              ? table.tinyint(name)
              : type.size === 'small'
                ? table.smallint(name)
                : type.size === 'medium'
                  ? table.mediumint(name)
                  : table.integer(name)
        break
      case 'boolean':
        builder = table.boolean(name)
        break
      case 'decimal':
        builder = table.decimal(name, type.precision, type.scale)
        break
      case 'float':
        builder = table.float(name, type.precision)
        break
      case 'double':
        builder = table.double(name)
        break
      case 'date':
        builder = table.date(name)
        break
      case 'dateTime':
        builder = table.datetime(name, { useTz: type.tz, precision: type.precision })
        break
      case 'timestamp':
        builder = table.timestamp(name, { useTz: type.tz, precision: type.precision })
        break
      case 'time':
        builder = table.time(name)
        break
      case 'year':
        builder = this.driver === 'mysql' ? table.specificType(name, 'year') : table.integer(name)
        break
      case 'json':
        builder = type.binary ? table.jsonb(name) : table.json(name)
        break
      case 'uuid':
        builder = table.uuid(name)
        break
      case 'enum':
        builder = table.enu(name, [...type.values])
        break
      case 'binary':
        builder = table.binary(name)
        break
    }
    if (modifiers.unsigned && type.kind !== 'increments') builder.unsigned()
    if (type.kind !== 'increments') {
      if (modifiers.nullable) builder.nullable()
      else builder.notNullable()
    }
    if (modifiers.useCurrent) builder.defaultTo(exec.fn.now())
    else if (modifiers.hasDefault) {
      const value = modifiers.default
      builder.defaultTo(
        value instanceof Expression
          ? exec.raw(value.sql)
          : typeof value === 'boolean' && this.driver !== 'pgsql'
            ? Number(value)
            : (value as never),
      )
    }
    if (modifiers.useCurrentOnUpdate && this.driver === 'mysql') {
      builder.defaultTo(exec.raw('CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'))
    }
    if (modifiers.comment !== undefined) builder.comment(modifiers.comment)
    if (modifiers.after !== undefined) builder.after(modifiers.after)
    if (modifiers.first) builder.first()
    if (modifiers.primary) builder.primary()
    if (modifiers.unique !== undefined) {
      builder.unique(modifiers.unique === true ? undefined : { indexName: modifiers.unique })
    }
    if (modifiers.index !== undefined) {
      builder.index(modifiers.index === true ? undefined : modifiers.index)
    }
    if (modifiers.change) builder.alter()
  }
}

function list(columns: string | readonly string[]): string[] {
  return typeof columns === 'string' ? [columns] : [...columns]
}

function dropCommand(
  kind: 'dropIndex' | 'dropUnique' | 'dropForeign',
  index: string | readonly string[],
): Command {
  return typeof index === 'string'
    ? { kind, columns: [], name: index }
    : { kind, columns: [...index], name: undefined }
}
