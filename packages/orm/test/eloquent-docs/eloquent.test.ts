// laravel.com/docs/12.x/eloquent, example by example.
import { DB } from '@amphion/database'
import { beforeEach, describe, expect, it } from 'vitest'
import { dialects, useDatabase } from '../../../database/test/dialects.ts'
import { Model, ModelNotFoundException, type ModelQueryBuilder } from '../../src/index.ts'
import { Destination, Flight, migrate } from './models.ts'

describe.each(dialects())('Eloquent docs: eloquent.md on $name', (dialect) => {
  useDatabase(dialect)

  beforeEach(async () => {
    await migrate()
    Flight.flushEventListeners()
    for (const [name, destination, price, active] of [
      ['Flight 10', 'San Diego', 150, true],
      ['Flight 20', 'Paris', 80, true],
      ['Flight 30', 'San Diego', 300, false],
    ] as const) {
      await Flight.create({ name, destination, price, active, departure: `${name} dep` })
    }
  })

  it('Retrieving Models', async () => {
    // foreach (Flight::all() as $flight) { echo $flight->name; }
    const names = (await Flight.all()).map((flight) => flight.name)
    expect(names.all()).toEqual(['Flight 10', 'Flight 20', 'Flight 30'])

    // Flight::where('active', 1)->orderBy('name')->take(10)->get();
    const flights = await Flight.where('active', 1).orderBy('name').limit(10).get()
    expect(flights.count()).toBe(2)

    // $freshFlight = $flight->fresh(); $flight->refresh();
    const flight = await Flight.where('name', 'Flight 10').firstOrFail()
    flight.name = 'Changed'
    expect((await flight.fresh())?.name).toBe('Flight 10')
    await flight.refresh()
    expect(flight.name).toBe('Flight 10')
  })

  it('Chunking Results, Lazy, Cursors', async () => {
    // Flight::chunk(200, function (Collection $flights) { ... });
    const seen: string[] = []
    await Flight.query()
      .orderBy('id')
      .chunk(2, (flights) => {
        seen.push(...flights.map((flight) => flight.name).all())
      })
    expect(seen).toHaveLength(3)

    // Flight::where('departed', true)->chunkById(200, fn ($flights) => $flights->each->update(...))
    await Flight.where('active', true).chunkById(1, async (flights) => {
      for (const flight of flights) await flight.update({ active: false })
    })
    expect(await Flight.where('active', true).count()).toBe(0)

    // foreach (Flight::lazy() as $flight) / foreach (Flight::where(...)->cursor() as $flight)
    const lazy: string[] = []
    for await (const flight of Flight.query().orderBy('id').lazy(2)) lazy.push(flight.name)
    const cursor: string[] = []
    for await (const flight of Flight.where('destination', 'San Diego').cursor())
      cursor.push(flight.name)
    expect(lazy).toHaveLength(3)
    expect(cursor).toEqual(['Flight 10', 'Flight 30'])
  })

  it('Advanced Subqueries', async () => {
    const paris = await Destination.create({ name: 'Paris' })
    await Flight.where('name', 'Flight 20').update({
      destination_id: paris.id,
      arrived_at: '2026-01-01 10:00:00',
    })
    // Destination::addSelect(['last_flight' => Flight::select('name')
    //   ->whereColumn('destination_id', 'destinations.id')->orderByDesc('arrived_at')->limit(1)])->get();
    const destinations = await Destination.query()
      .select('destinations.*')
      .selectSub(
        Flight.select('name')
          .whereColumn('destination_id', 'destinations.id')
          .orderByDesc('arrived_at')
          .limit(1),
        'last_flight',
      )
      .get()
    expect(destinations.first()?.getAttribute('last_flight')).toBe('Flight 20')
  })

  it('Retrieving Single Models / Aggregates', async () => {
    const first = await Flight.where('active', 1).first()
    expect(first?.name).toBe('Flight 10')
    expect((await Flight.firstWhere('active', 1))?.name).toBe('Flight 10')
    await expect(Flight.findOrFail(999)).rejects.toBeInstanceOf(ModelNotFoundException)
    await expect(Flight.where('price', '>', 1000).firstOrFail()).rejects.toBeInstanceOf(
      ModelNotFoundException,
    )

    // $flight = Flight::firstOrCreate(['name' => 'London to Paris'], ['delayed' => 1, 'arrival_time' => ...])
    const created = await Flight.firstOrCreate({ name: 'London to Paris' }, { delayed: true })
    expect(created.delayed).toBe(true)
    const fresh = await Flight.firstOrNew({ name: 'Tokyo to Sydney' })
    expect(fresh.exists).toBe(false)

    // $count = Flight::where('active', 1)->count(); $max = Flight::where('active', 1)->max('price');
    expect(await Flight.where('active', 1).count()).toBe(3)
    expect(await Flight.where('active', 1).max('price')).toBe(150)
  })

  it('Inserting and Updating Models', async () => {
    // $flight = new Flight; $flight->name = $request->name; $flight->save();
    const flight = new Flight()
    flight.name = 'Flight 40'
    await flight.save()
    expect(flight.exists).toBe(true)

    // $flight = Flight::find(1); $flight->name = 'Paris to London'; $flight->save();
    const found = (await Flight.find(flight.id)) as Flight
    found.name = 'Paris to London'
    await found.save()

    // Flight::where('active', 1)->where('destination', 'San Diego')->update(['delayed' => 1]);
    expect(
      await Flight.where('active', 1).where('destination', 'San Diego').update({ delayed: true }),
    ).toBe(1)

    // isDirty / isClean / wasChanged / getOriginal / getChanges
    const user = await Flight.findOrFail(flight.id)
    user.name = 'Painter'
    expect(user.isDirty()).toBe(true)
    expect(user.isDirty('name')).toBe(true)
    expect(user.isDirty(['price', 'name'])).toBe(true)
    expect(user.isClean('price')).toBe(true)
    expect(user.getOriginal('name')).toBe('Paris to London')
    await user.save()
    expect(user.wasChanged()).toBe(true)
    expect(user.wasChanged(['name', 'price'])).toBe(true)
    expect(Object.keys(user.getChanges())).toContain('name')

    // Flight::updateOrCreate(['departure' => 'Oakland', 'destination' => 'San Diego'], ['price' => 99]);
    const upserted = await Flight.updateOrCreate(
      { departure: 'Oakland', destination: 'San Diego' },
      { price: 99, name: 'Oakland' },
    )
    expect(upserted.price).toBe(99)

    // Flight::upsert([...], uniqueBy: ['departure', 'destination'], update: ['price']);
    await Flight.query().upsert(
      [
        { name: 'Oakland', departure: 'Oakland', destination: 'San Diego', price: 199 },
        { name: 'Chicago', departure: 'Chicago', destination: 'New York', price: 150 },
      ],
      ['departure', 'destination'],
      ['price'],
    )
    expect((await Flight.firstWhere('departure', 'Oakland'))?.price).toBe(199)
    expect(await Flight.where('departure', 'Chicago').count()).toBe(1)
  })

  it('Mass Assignment', async () => {
    // $flight = Flight::create(['name' => 'London to Paris']);
    const flight = await Flight.create({ name: 'London to Paris', id: 999 } as Record<
      string,
      unknown
    >)
    expect(flight.id).not.toBe(999)
    // $flight->fill(['name' => 'Amsterdam to Frankfurt']);
    flight.fill({ name: 'Amsterdam to Frankfurt' })
    expect(flight.name).toBe('Amsterdam to Frankfurt')
    // JSON columns: options is fillable, nested keys are mass assigned with it.
    await flight.update({ options: { meal: 'veg' } })
    expect((await Flight.findOrFail(flight.id)).options).toEqual({ meal: 'veg' })
    // Model::unguard() / Model::preventSilentlyDiscardingAttributes()
    await Model.unguarded(async () => {
      const unguarded = new Flight({ id: 4242, name: 'Unguarded' } as Record<string, unknown>)
      expect(unguarded.id).toBe(4242)
    })
  })

  it('Deleting Models and Soft Deleting', async () => {
    const flight = await Flight.findOrFail(1)
    await flight.delete()
    expect(flight.trashed()).toBe(true)
    // Flight::destroy(1); Flight::destroy([1, 2, 3]);
    expect(await Flight.destroy([2, 3])).toBe(2)
    expect(await Flight.count()).toBe(0)
    // Flight::withTrashed()->where('airline_id', 1)->get(); ->restore();
    expect(await Flight.withTrashed().count()).toBe(3)
    expect(await Flight.onlyTrashed().count()).toBe(3)
    await Flight.withTrashed().where('id', 1).restore()
    expect(await Flight.count()).toBe(1)
    // $flight->forceDelete(); Flight::where('airline_id', 1)->forceDelete();
    await (await Flight.findOrFail(1)).forceDelete()
    await Flight.onlyTrashed().forceDelete()
    expect(await Flight.withTrashed().count()).toBe(0)
  })

  it('Replicating Models / Comparing Models', async () => {
    const shipping = await Flight.findOrFail(1)
    const billing = shipping.replicate().fill({ name: 'Replica', departure: 'Replica dep' })
    await billing.save()
    expect(billing.id).not.toBe(shipping.id)
    expect(billing.destination).toBe(shipping.destination)
    expect(shipping.is(await Flight.find(1))).toBe(true)
    expect(shipping.isNot(billing)).toBe(true)
  })

  it('Query Scopes', async () => {
    // Global scopes: static booted() { static::addGlobalScope('ancient', fn ($q) => ...) }
    class AncientFlight extends Flight {
      static table = 'flights'
      static booted(): void {
        this.addGlobalScope('cheap', (query: ModelQueryBuilder<Flight>) => {
          query.where('price', '<', 200)
        })
      }
    }
    expect(await AncientFlight.count()).toBe(2)
    expect(await AncientFlight.query().withoutGlobalScope('cheap').count()).toBe(3)
    expect(await AncientFlight.query().withoutGlobalScopes().count()).toBe(3)

    // Local scopes: User::popular()->active()->orderBy('created_at')->get();
    expect(await Flight.query().popular().active().count()).toBe(1)
    // or-ed scopes: User::popular()->orWhere->active()
    expect(
      await Flight.query()
        .popular()
        .orWhere((q) => q.where('active', true))
        .count(),
    ).toBe(3)
    // Dynamic scopes: User::ofType('admin')->get();
    expect(await Flight.query().ofDestination('Paris').count()).toBe(1)
  })

  it('Events, Observers and Muting', async () => {
    const log: string[] = []
    // static booted(): static::created(function (User $user) { ... });
    Flight.created((flight) => {
      log.push(`created ${flight.name}`)
    })
    class FlightObserver {
      updated(flight: Flight) {
        log.push(`updated ${flight.name}`)
      }
      deleting(flight: Flight) {
        log.push(`deleting ${flight.name}`)
      }
    }
    Flight.observe(FlightObserver)
    const flight = await Flight.create({ name: 'Observed' })
    await flight.update({ price: 5 })
    await flight.delete()
    expect(log).toEqual(['created Observed', 'updated Observed', 'deleting Observed'])
    // Model::withoutEvents / saveQuietly
    await Model.withoutEvents(() => Flight.create({ name: 'Quiet' }))
    const quiet = new Flight({ name: 'Quiet 2' })
    await quiet.saveQuietly()
    expect(log).toHaveLength(3)
    expect(await DB.table('flights').where('name', 'Quiet 2').count()).toBe(1)
  })
})
