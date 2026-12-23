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
  // Not accepted in standard junk loads.
  doNotTake: {
    en: ['Hazardous chemicals', 'Paint', 'Fuel and other flammable liquids', 'Propane tanks', 'Asbestos', 'Medical waste', 'Other regulated materials'],
    es: ['Productos químicos peligrosos', 'Pintura', 'Combustible y otros líquidos inflamables', 'Tanques de propano', 'Asbesto', 'Desechos médicos', 'Otros materiales regulados'],
    vi: ['Hóa chất độc hại', 'Sơn', 'Xăng dầu và chất lỏng dễ cháy khác', 'Bình gas propane', 'Amiăng', 'Rác thải y tế', 'Các vật liệu khác phải xử lý theo quy định'],
  },
  // Sometimes possible, so customers should ask before they book.
  askFirst: {
    en: ['Tires', 'Batteries', 'Refrigerants', 'Concrete and dirt', 'Unusually heavy debris'],
    es: ['Llantas', 'Baterías', 'Refrigerantes', 'Concreto y tierra', 'Escombros muy pesados'],
    vi: ['Vỏ xe', 'Pin và bình ắc quy', 'Gas lạnh', 'Bê tông và đất', 'Xà bần quá nặng'],
  },
  // PLACEHOLDER: owner to supply
  googleBusinessProfileUrl: null as string | null,
}
