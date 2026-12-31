/* ===== HEETLAK Mobile — final navigation model (pure, testable) =====
 * One app, many roles. The tabs for each role are fixed by this module.
 * Roles and business types come from the server; nothing here grants access.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.HEETLAK_NAV = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* Backend role code -> internal screen role.
   * r = restaurant owner, p = pharmacy owner, h = home business,
   * m = merchant/store/supermarket, k = driver, a = admin desk, c = customer.
   */
  var ROLE_MAP = {
    CUSTOMER: 'c',
    DRIVER: 'k',
    MERCHANT: 'm',
    BUSINESS_OWNER: 'm',
    STORE_MANAGER: 'm',
    EMPLOYEE: 'm',
    RESTAURANT_OWNER: 'r',
    PHARMACY_OWNER: 'p',
    SUPERMARKET_OWNER: 'm',
    STORE_OWNER: 'm',
    HOME_BUSINESS_OWNER: 'h',
    ADMIN: 'a',
    ADMINISTRATOR: 'a',
    SYSTEM_OWNER: 'a',
    OPERATIONS_MANAGER: 'a',
    FINANCE_MANAGER: 'a',
    SUPPORT_AGENT: 'a'
  };

  function tab(key, view, icon, ar, en) {
    return { key: key, view: view, icon: icon, ar: ar, en: en };
  }

  var CUSTOMER = [
    tab('home', 'home', 'home', 'الرئيسية', 'Home'),
    tab('explore', 'explore', 'grid', 'استكشف', 'Explore'),
    tab('orders', 'orders', 'list', 'طلباتي', 'Orders'),
    tab('me', 'me', 'user', 'حسابي', 'Account')
  ];
  var DRIVER = [
    tab('dhome', 'dhome', 'home', 'الرئيسية', 'Home'),
    tab('rj', 'rj', 'bike', 'مهامي', 'My Jobs'),
    tab('re', 're', 'wallet', 'المحفظة', 'Wallet'),
    tab('me', 'me', 'user', 'حسابي', 'Account')
  ];
  var RESTAURANT = [
    tab('rhome', 'rhome', 'home', 'الرئيسية', 'Home'),
    tab('rm', 'rm', 'list', 'الطلبات', 'Orders'),
    tab('rmenu', 'rp', 'bag', 'المنيو', 'Menu'),
    tab('me', 'me', 'user', 'الحساب', 'Account')
  ];
  var SUPERMARKET = [
    tab('rm', 'rm', 'list', 'الطلبات', 'Orders'),
    tab('rprep', 'rprep', 'bag', 'التجهيز', 'Prep'),
    tab('me', 'me', 'user', 'الحساب', 'Account')
  ];
  var PHARMACY = [
    tab('rm', 'rm', 'list', 'الطلبات', 'Orders'),
    tab('rchats', 'rchats', 'chat', 'المحادثات', 'Chats'),
    tab('me', 'me', 'user', 'الحساب', 'Account')
  ];
  var STORE = [
    tab('rm', 'rm', 'list', 'الطلبات', 'Orders'),
    tab('rproducts', 'rp', 'bag', 'المنتجات', 'Products'),
    tab('me', 'me', 'user', 'الحساب', 'Account')
  ];
  var ADMIN = [
    tab('admin', 'admin', 'shield', 'الإدارة', 'Admin'),
    tab('me', 'me', 'user', 'حسابي', 'Account')
  ];

  var FALLBACK = { c: CUSTOMER, k: DRIVER, m: STORE, r: RESTAURANT, p: PHARMACY, h: STORE, a: ADMIN };

  /* Final surface for one role + business type. */
  function surface(role, bizType) {
    if (role === 'c') return { kind: 'customer', tabs: CUSTOMER };
    if (role === 'k') return { kind: 'driver', tabs: DRIVER };
    if (role === 'a') return { kind: 'admin', tabs: ADMIN };
    if (role === 'r') return { kind: 'restaurant', tabs: RESTAURANT };
    if (role === 'p') return { kind: 'pharmacy', tabs: PHARMACY };
    if (role === 'h') return { kind: 'home', tabs: STORE };
    if (role === 'm') {
      if (bizType === 'groc') return { kind: 'supermarket', tabs: SUPERMARKET };
      if (bizType === 'hb') return { kind: 'home', tabs: STORE };
      return { kind: 'store', tabs: STORE };
    }
    return { kind: 'customer', tabs: CUSTOMER };
  }

  /* Map a list of backend role codes to internal roles (unique, stable order). */
  function mapRoles(codes) {
    var out = [];
    (codes || []).forEach(function (c) {
      var r = ROLE_MAP[String(c || '').toUpperCase()];
      if (r && out.indexOf(r) < 0) out.push(r);
    });
    return out;
  }

  /* Tabs as [key, icon] pairs for the existing bottom navigation renderer. */
  function tabs(role, bizType) {
    return surface(role, bizType).tabs.map(function (t) { return [t.key, t.icon]; });
  }

  /* Which tab key is active for a given screen/view name. */
  function tabForView(view, role, bizType) {
    if (role === 'c') {
      var map = {
        home: 'home', merchant: 'home', sl: 'home', rxu: 'home', rxs: 'home', rxc: 'home',
        explore: 'explore', cats: 'explore',
        orders: 'orders', order: 'orders', aorder: 'orders', done: 'orders',
        cart: 'cart', checkout: 'cart', pay: 'cart',
        me: 'me', reg: 'me', wallet: 'me', walletTx: 'me', payMethods: 'me', refunds: 'me',
        topup: 'me', addresses: 'me', addressEdit: 'me', favorites: 'me', support: 'me',
        notifs: 'me', settings: 'me', setPrivacy: 'me', profile: 'me', tickets: 'me',
        ticket: 'me', reviews: 'me', sessions: 'me'
      };
      return map[view] || 'me';
    }
    var list = surface(role, bizType).tabs;
    for (var i = 0; i < list.length; i++) if (list[i].view === view) return list[i].key;
    return list[0] ? list[0].key : 'me';
  }

  /* True when the current role owns the given tab. */
  function hasTab(role, bizType, key) {
    return surface(role, bizType).tabs.some(function (t) { return t.key === key; });
  }

  return {
    VERSION: '1.0',
    ROLE_MAP: ROLE_MAP,
    surface: surface,
    mapRoles: mapRoles,
    tabs: tabs,
    tabForView: tabForView,
    hasTab: hasTab,
    fallback: FALLBACK
  };
});
