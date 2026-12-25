export const NAV_ITEMS = [
  {
    key: '/policy',
    label: 'Policy setup',
    title: 'Policy setup',
    roles: ['admin'],
    real: true,
  },
  {
    key: '/cases',
    label: 'Case management',
    title: 'Case management',
    roles: ['maker', 'checker', 'admin'],
    real: true,
  },
  {
    key: '/approvals',
    label: 'Approval panel',
    title: 'Approval panel',
    roles: ['checker'],
    real: true,
  },
  {
    key: '/ledger',
    label: 'Settlement ledger',
    title: 'Settlement ledger',
    roles: ['maker', 'admin'],
    real: true,
  },
  { key: '/users', label: 'Users', title: 'Users', roles: ['admin'], real: true },
  {
    key: '/data',
    label: 'Data management',
    title: 'Data management',
    roles: ['admin'],
    real: true,
  },
  { key: '/loans', label: 'Loans', title: 'Loans', roles: ['maker', 'admin'], real: true },
];

export const navFor = (role) => NAV_ITEMS.filter((i) => i.roles.includes(role));
export const homeFor = (role) =>
  role === 'admin' ? '/users' : (navFor(role)[0] ?? NAV_ITEMS[0]).key;
