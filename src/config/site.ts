// Every owner-supplied value lives here. Anything marked PLACEHOLDER is not confirmed yet.
export const site = {
  name: 'ADC Hauling',
  phone: { display: '(713) 960-2262', tel: '+17139602262' },
  email: 'didihauling@gmail.com',
  serviceArea: {
    en: 'Houston and surrounding areas',
    es: 'Houston y sus alrededores',
    vi: 'Houston và các vùng lân cận',
  },
  // PLACEHOLDER: owner to supply (items ADC does not take)
  doNotTake: null as { en: string[]; es: string[]; vi: string[] } | null,
  // PLACEHOLDER: owner to supply
  googleBusinessProfileUrl: null as string | null,
}
