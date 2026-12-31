import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const NAV = require('../src/mobile-nav.js');

test('role codes map to internal roles', () => {
  assert.deepEqual(NAV.mapRoles(['CUSTOMER', 'RESTAURANT_OWNER']), ['c', 'r']);
  assert.deepEqual(NAV.mapRoles(['PHARMACY_OWNER', 'CUSTOMER']), ['p', 'c']);
  assert.deepEqual(NAV.mapRoles(['SUPERMARKET_OWNER']), ['m']);
  assert.deepEqual(NAV.mapRoles(['HOME_BUSINESS_OWNER']), ['h']);
  assert.deepEqual(NAV.mapRoles(['DRIVER', 'UNKNOWN', 'DRIVER']), ['k']);
  assert.deepEqual(NAV.mapRoles([]), []);
});

test('customer has exactly 4 tabs; cart is not a tab', () => {
  const keys = NAV.tabs('c').map((t) => t[0]);
  assert.deepEqual(keys, ['home', 'explore', 'orders', 'me']);
  assert.equal(keys.includes('cart'), false);
  assert.equal(keys.includes('wallet'), false);
});

test('restaurant has 4 tabs', () => {
  assert.deepEqual(NAV.surface('r').tabs.map((t) => t.key), ['rhome', 'rm', 'rmenu', 'me']);
  assert.equal(NAV.surface('r').kind, 'restaurant');
});

test('supermarket has 3 tabs and uses prep', () => {
  const s = NAV.surface('m', 'groc');
  assert.equal(s.kind, 'supermarket');
  assert.deepEqual(s.tabs.map((t) => t.key), ['rm', 'rprep', 'me']);
});

test('store and home business have 3 tabs', () => {
  assert.deepEqual(NAV.surface('m', 'ret').tabs.map((t) => t.key), ['rm', 'rproducts', 'me']);
  assert.deepEqual(NAV.surface('h').tabs.map((t) => t.key), ['rm', 'rproducts', 'me']);
});

test('pharmacy has 3 tabs including chats', () => {
  const s = NAV.surface('p');
  assert.equal(s.kind, 'pharmacy');
  assert.deepEqual(s.tabs.map((t) => t.key), ['rm', 'rchats', 'me']);
});

test('driver has 4 tabs', () => {
  assert.deepEqual(NAV.tabs('k').map((t) => t[0]), ['dhome', 'rj', 're', 'me']);
});

test('active tab mapping follows the role surface', () => {
  assert.equal(NAV.tabForView('merchant', 'c'), 'home');
  assert.equal(NAV.tabForView('cart', 'c'), 'cart');
  assert.equal(NAV.tabForView('wallet', 'c'), 'me');
  assert.equal(NAV.tabForView('rp', 'r'), 'rmenu');
  assert.equal(NAV.tabForView('rp', 'm', 'groc'), 'rm');
  assert.equal(NAV.tabForView('rp', 'm', 'ret'), 'rproducts');
  assert.equal(NAV.tabForView('rchats', 'p'), 'rchats');
  assert.equal(NAV.tabForView('rprep', 'm', 'groc'), 'rprep');
});

test('hasTab checks role ownership', () => {
  assert.equal(NAV.hasTab('c', '', 'home'), true);
  assert.equal(NAV.hasTab('c', '', 'rm'), false);
  assert.equal(NAV.hasTab('m', 'groc', 'rprep'), true);
  assert.equal(NAV.hasTab('m', 'ret', 'rprep'), false);
});
