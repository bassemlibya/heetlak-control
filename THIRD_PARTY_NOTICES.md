# Third-party notices

## Enatega food-delivery-multivendor

- Repository: https://github.com/enatega/food-delivery-multivendor
- License: MIT (Copyright (c) 2023 Ninjas Code)
- Verified: 2026-12-30 through the GitHub API (`license.spdx_id = MIT`, default branch `main`).
- Original file used: `enatega-multivendor-app/src/components/OrderDetail/OrderStatusTimeline.js`
- HEETLAK destination: `src/order-timeline.js` (copied to `www/order-timeline.js` by the build)
- Modifications:
  - Removed React Native / Expo / theme dependencies.
  - Kept the status-step list, active-step index, cancellation clamp, progress percentage calculation and rail-inset calculation.
  - Exposed the logic as a vanilla browser helper `OrderTimeline.progress(status)` used by `src/driver-ops.js` to display the delivery progress of each assigned order.
  - Added Arabic/English step labels for HEETLAK.

Full MIT license text:

```
MIT License

Copyright (c) 2023 Ninjas Code

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
