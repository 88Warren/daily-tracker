import fs from 'fs'
import path from 'path'
import { BLANK_USER_HIDDEN_CARDS } from './blankUser'

it('hides every built-in card the client knows about', () => {
  const catalog = fs.readFileSync(path.join(__dirname, '../../../client/src/cardCatalog.ts'), 'utf8')
  const ids = [...catalog.matchAll(/id: '([a-z]+:[a-z_]+)'/g)].map((m) => m[1])
  expect(ids.length).toBeGreaterThan(15)
  expect([...BLANK_USER_HIDDEN_CARDS].sort()).toEqual([...ids].sort())
})
