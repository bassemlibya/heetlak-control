# HAOMA Quick Desk — Security Hardening (1.0.0)

## Rate limiting
Application-level distributed rate limiting is not safely implementable in the current architecture because there is no shared state store (KV/Redis) bound to the Worker. An in-memory per-isolate limiter would be bypassable and could throttle legitimate devices inconsistently.

### Recommendation
Use Cloudflare Rate Limiting rules (platform-level) on:
- `/api/quickdesk/devices/register`
- `/api/quickdesk/devices/heartbeat`
- `/api/quickdesk/events`
- `/api/quickdesk/orders/*/print`
- `/api/quickdesk/events/*/ack`
- Authentication failures (401 responses)

Suggested scopes:
- Per device token for operational endpoints.
- Per source IP for registration and invalid auth attempts.
- Return HTTP 429 with `Retry-After`.

## Token storage
Web interface:
- Token stored in `localStorage` (required for Bearer model).
- Never logged or placed in URLs.
- Cleared on "مسح التفعيل" and on revoke handling.
- Invalid/revoked tokens result in 401 and UI prompts re-activation.

Future Windows desktop client:
- Use Windows Credential Manager (or OS-backed secure storage).
- Do not use ordinary localStorage as final credential store.

## Cookie evaluation
Moving device auth to HttpOnly Secure SameSite cookies would require CSRF protection and changes to all operational endpoints. Not implemented in 1.0.0; documented as future option.

## Credential exposure
- Device token shown once at registration.
- Only SHA-256 hash stored in D1.
- No token in logs or API responses after registration.