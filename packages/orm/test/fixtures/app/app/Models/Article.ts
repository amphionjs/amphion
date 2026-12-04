import { Model } from '../../../../../src/index.ts'

export default class Article extends Model {
  static fillable: string[] = ['title', 'slug']
  static timestamps = false
  declare id: number
  declare title: string
  declare slug: string
}
