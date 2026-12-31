# HAOMA Quick Desk — Physical Thermal Printer UAT (1.0.0)

## Status
BLOCKED — no physical thermal printer hardware was available in this environment.

## Required test matrix
For each printer (58mm and 80mm):
1. Arabic RTL text rendering.
2. Product and order alignment.
3. Logo rendering.
4. Correct paper width.
5. Text wrapping and clipping.
6. Long order printing.
7. Consecutive printing.
8. Duplicate print prevention.
9. Printer disconnect/reconnect.
10. Print failure reporting.

## Record for each run
- Printer model.
- Connection type (USB/BT/Network).
- Device/browser.
- Paper width.
- Result per test item.
- Evidence (receipt photo or note).

## Rules
- Never mark a physical test as passed unless performed on actual hardware.
- Browser print dialog opening does not equal physical receipt verification.