// Every owner-supplied value lives here. Anything marked PLACEHOLDER is not confirmed yet.
export const site = {
  name: 'ADC Hauling',
  // PLACEHOLDER: owner to supply
  phone: { display: '(555) 555-0100', tel: '+15555550100' },
  // PLACEHOLDER: owner to supply
  email: 'quotes@example.com',
  // PLACEHOLDER: owner to supply
  serviceArea: {
    en: '[Service area to be confirmed]',
    es: '[Zona de servicio por confirmar]',
    vi: '[Khu vực phục vụ sẽ được xác nhận]',
  },
  // PLACEHOLDER: owner to supply (items ADC does not take)
  doNotTake: null as { en: string[]; es: string[]; vi: string[] } | null,
  // PLACEHOLDER: owner to supply
  googleBusinessProfileUrl: null as string | null,
}
