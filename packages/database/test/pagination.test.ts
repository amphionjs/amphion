import { Application, Container } from '@amphion/core'
import { afterEach, describe, expect, it } from 'vitest'
import { LengthAwarePaginator } from '../src/index.ts'

afterEach(() => Container.setInstance(undefined))

describe('pagination links', () => {
  it("have Laravel's English labels, or the translator's when one is bound", () => {
    const paginator = new LengthAwarePaginator([1, 2], 4, 2, 1, { path: '/posts' })
    const labels = () => paginator.linkCollection().map((link) => link.label)
    expect(labels()).toEqual(['&laquo; Previous', '1', '2', 'Next &raquo;'])

    const app = Application.configure({ basePath: process.cwd() }).create()
    app.instance(Symbol.for('amphion.translation.translator'), {
      translate: (key: string) =>
        ({ 'pagination.previous': '&laquo; Zurück', 'pagination.next': 'Weiter &raquo;' })[key],
    })
    expect(labels()).toEqual(['&laquo; Zurück', '1', '2', 'Weiter &raquo;'])
  })
})
