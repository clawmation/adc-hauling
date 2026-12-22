import { findPlaceholders } from '../../scripts/check-launch.mjs'

const real = `export const site = {
  phone: { display: '(213) 555-0148', tel: '+12135550148' },
  email: 'quotes@adchauling.com',
  serviceArea: { en: 'Orange County, CA', vi: 'Quận Cam, CA' },
}`

test('real values pass', () => {
  expect(findPlaceholders(real)).toEqual([])
})

test('each placeholder is reported', () => {
  expect(findPlaceholders(real.replace('(213) 555-0148', '(555) 555-0100'))).toHaveLength(1)
  expect(findPlaceholders(real.replace('+12135550148', '+15555550100'))).toHaveLength(1)
  expect(findPlaceholders(real.replace('quotes@adchauling.com', 'quotes@example.com'))).toHaveLength(1)
  expect(findPlaceholders(real.replace('Orange County, CA', '[Service area to be confirmed]'))).toHaveLength(1)
  expect(findPlaceholders(real.replace('Quận Cam, CA', '[Khu vực phục vụ sẽ được xác nhận]'))).toHaveLength(1)
})
