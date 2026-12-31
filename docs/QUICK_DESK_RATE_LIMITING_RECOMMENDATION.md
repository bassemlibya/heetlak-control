# HAOMA Quick Desk — Cloudflare Rate Limiting Recommendation (1.0.0)

No Cloudflare configuration changes were applied.

## Endpoints and recommended limits
| Endpoint | Scope | Suggested limit | Action |
|---|---|---|---|
| POST /api/quickdesk/devices/register | per source IP | 10/min | 429 + Retry-After |
| POST /api/quickdesk/devices/heartbeat | per device token | 120/min | 429 + Retry-After |
| GET /api/quickdesk/events | per device token | 120/min | 429 + Retry-After |
| POST /api/quickdesk/orders/*/print | per device token | 60/min | 429 + Retry-After |
| POST /api/quickdesk/events/*/ack | per device token | 120/min | 429 + Retry-After |
| 401 responses (invalid auth) | per source IP | 20/min | temporary block/429 |

## Notes
- Per-device scope avoids blocking multiple cashier devices.
- Do not use only IP for operational endpoints behind shared NAT.
- Mitigation: HTTP 429 with Retry-After, no credential exposure.
- Platform-level rules are recommended because application-level shared state is unavailable.