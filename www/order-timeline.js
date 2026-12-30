/* HEETLAK — delivery status timeline helper.
 * Adapted from Enatega food-delivery-multivendor (MIT License, Copyright (c) 2023 Ninjas Code):
 * enatega-multivendor-app/src/components/OrderDetail/OrderStatusTimeline.js
 * The original React Native component computed the active step, progress
 * percentage, rail inset and cancellation clamp. This vanilla adaptation keeps
 * that progress logic and exposes it as a small reusable client helper.
 * See THIRD_PARTY_NOTICES.md for the full license text.
 */
(function (root) {
  'use strict';
  var STEPS = [
    { key: 'pending', ar: 'تم استلام الطلب', en: 'Order placed', icon: 'list' },
    { key: 'confirmed', ar: 'تم القبول', en: 'Confirmed', icon: 'check' },
    { key: 'preparing', ar: 'قيد التجهيز', en: 'Preparing', icon: 'bag' },
    { key: 'out_for_delivery', ar: 'في الطريق', en: 'On the way', icon: 'bike' },
    { key: 'delivered', ar: 'تم التسليم', en: 'Delivered', icon: 'check' }
  ];
  var CANCELLED = ['cancelled'];

  function progress(currentStatus) {
    var steps = STEPS.slice();
    var rawIndex = -1;
    for (var i = 0; i < steps.length; i++) { if (steps[i].key === currentStatus) { rawIndex = i; break; } }
    if (CANCELLED.indexOf(currentStatus) >= 0) rawIndex = 0;
    var safeIndex = Math.max(0, rawIndex);
    var percent = steps.length > 1 ? (safeIndex / (steps.length - 1)) * 100 : 0;
    var railInset = 50 / steps.length;
    return {
      steps: steps,
      currentIndex: rawIndex,
      safeIndex: safeIndex,
      activeKey: steps[safeIndex].key,
      cancelled: CANCELLED.indexOf(currentStatus) >= 0,
      progressPercent: percent.toFixed(1) + '%',
      railInsetPercent: railInset.toFixed(1) + '%',
      stepCount: steps.length
    };
  }

  root.OrderTimeline = { STEPS: STEPS, progress: progress };
})(typeof window !== 'undefined' ? window : this);
