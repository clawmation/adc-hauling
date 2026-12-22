import { formatDay, formatMoment, formatPrice, jobSchema, priceInput } from '@/lib/admin/jobs'

const job = { status: 'new', price: '', date: '' }

test('price is typed in dollars and kept in cents', () => {
  for (const [typed, cents] of [['350', 35000], ['350.5', 35050], ['$1,250.50', 125050], ['0', 0], [' 80 ', 8000], ['', null]] as const)
    expect(jobSchema.parse({ ...job, price: typed }).price, typed).toBe(cents)
  for (const typed of ['abc', '-5', '1.234', '1,2', '3 50', '99999999999', 'NaN'])
    expect(jobSchema.safeParse({ ...job, price: typed }).success, typed).toBe(false)
})
test('a quoted job needs its price and a scheduled one its date', () => {
  expect(jobSchema.safeParse({ ...job, status: 'quoted' }).error?.issues[0].path).toEqual(['price'])
  expect(jobSchema.safeParse({ ...job, status: 'quoted', price: '0' }).success).toBe(true)
  expect(jobSchema.safeParse({ ...job, status: 'scheduled' }).error?.issues[0].path).toEqual(['date'])
  expect(jobSchema.parse({ ...job, status: 'scheduled', date: '2026-12-28' }).date).toBe('2026-12-28')
})
test('unknown statuses and impossible dates are refused', () => {
  expect(jobSchema.safeParse({ ...job, status: 'paid' }).success).toBe(false)
  for (const date of ['2026-02-30', 'tomorrow', '12/28/2026']) expect(jobSchema.safeParse({ ...job, date }).success, date).toBe(false)
})
test('prices and dates as shown', () => {
  expect(formatPrice(35000)).toBe('$350')
  expect(formatPrice(125050)).toBe('$1,250.50')
  expect([priceInput(null), priceInput(35000), priceInput(35050)]).toEqual(['', '350', '350.50'])
  expect(formatDay('2026-12-28')).toBe('Mon, Dec 28')
  expect(formatMoment('2026-12-22T21:05:00Z')).toMatch(/^Dec 22, 3:05\sPM$/)
})
