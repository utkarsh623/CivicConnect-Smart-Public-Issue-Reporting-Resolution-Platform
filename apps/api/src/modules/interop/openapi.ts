export const OPENAPI_SPEC = {
  openapi: '3.1.0',
  info: {
    title: 'CivicConnect API',
    version: '0.1.0',
    description:
      'Independent civic-issue reporting and resolution platform for India. Official resolution tracking applies only where a local authority has onboarded. Emergencies: call 112.',
  },
  servers: [{ url: '/api/v1', description: 'CivicConnect REST API v1' }],
  paths: {
    '/health': { get: { summary: 'Liveness probe', tags: ['System'] } },
    '/ready': { get: { summary: 'Readiness probe (MongoDB + Redis)', tags: ['System'] } },
    '/meta': { get: { summary: 'Platform disclosure & 112 emergency notice', tags: ['System'] } },
    '/openapi.json': { get: { summary: 'OpenAPI 3.1 specification', tags: ['System'] } },
    '/auth/csrf': {
      get: { summary: 'Issue HMAC double-submit CSRF cookie/token', tags: ['Auth'] },
    },
    '/auth/register': {
      post: { summary: 'Register CITIZEN with consent & 18+ check', tags: ['Auth'] },
    },
    '/auth/login': {
      post: { summary: 'Authenticate & set HttpOnly session cookies', tags: ['Auth'] },
    },
    '/auth/refresh': {
      post: { summary: 'Rotate refresh token (reuse detection)', tags: ['Auth'] },
    },
    '/auth/logout': { post: { summary: 'Revoke current refresh token family', tags: ['Auth'] } },
    '/auth/verify-email': {
      post: { summary: 'Verify email with single-use token', tags: ['Auth'] },
    },
    '/auth/forgot-password': { post: { summary: 'Send password reset token', tags: ['Auth'] } },
    '/auth/reset-password': {
      post: { summary: 'Reset password & revoke all sessions', tags: ['Auth'] },
    },
    '/auth/me': { get: { summary: 'Get sanitized current user', tags: ['Auth'] } },
    '/auth/sessions': { get: { summary: 'List active sessions', tags: ['Auth'] } },
    '/auth/sessions/{id}': { delete: { summary: 'Revoke owned session', tags: ['Auth'] } },
    '/me/issues': { get: { summary: 'List issues reported by current user', tags: ['Me'] } },
    '/me/export': { get: { summary: 'Export personal data JSON (DPDP)', tags: ['Me'] } },
    '/me': { delete: { summary: 'Delete/anonymize account (DPDP)', tags: ['Me'] } },
    '/geo/resolve': {
      get: { summary: 'Resolve [lng, lat] to jurisdiction & authority', tags: ['Geo'] },
    },
    '/geo/units': { get: { summary: 'List versioned geo units', tags: ['Geo'] } },
    '/authorities': { get: { summary: 'Public authority directory', tags: ['Authorities'] } },
    '/uploads/sign': {
      post: { summary: 'Issue presigned direct PUT upload URL', tags: ['Uploads'] },
    },
    '/uploads/verify': {
      post: { summary: 'Verify magic bytes & strip EXIF via sharp', tags: ['Uploads'] },
    },
    '/issues': {
      get: { summary: 'Paginated public issues list', tags: ['Issues'] },
      post: { summary: 'Create issue with atomic publicId & geo-routing', tags: ['Issues'] },
    },
    '/issues/map': {
      get: { summary: 'Bbox grid clusters or capped map points', tags: ['Issues'] },
    },
    '/issues/nearby': {
      get: { summary: 'Spherical $geoNear paginated nearby search', tags: ['Issues'] },
    },
    '/issues/check-duplicates': {
      post: { summary: 'EN/HI duplicate candidate check', tags: ['Issues'] },
    },
    '/issues/{id}': { get: { summary: 'Public issue detail & timeline', tags: ['Issues'] } },
    '/issues/{id}/status': {
      patch: { summary: 'State-machine status transition', tags: ['Workflow'] },
    },
    '/issues/{id}/assign': {
      patch: { summary: 'Assign authority/department/staff', tags: ['Workflow'] },
    },
    '/issues/{id}/confirm': {
      post: { summary: 'Confirm resolution (RESOLVED -> CLOSED)', tags: ['Workflow'] },
    },
    '/issues/{id}/reopen': {
      post: { summary: 'Reporter reopen (once within 14d)', tags: ['Workflow'] },
    },
    '/issues/{id}/upvote': {
      post: { summary: 'Idempotent upvote ("I am affected too")', tags: ['Smart'] },
      delete: { summary: 'Remove upvote', tags: ['Smart'] },
    },
    '/issues/{id}/comments': {
      get: { summary: 'List comments (INTERNAL filtered by role/scope)', tags: ['Workflow'] },
      post: { summary: 'Post PUBLIC or scoped INTERNAL comment', tags: ['Workflow'] },
    },
    '/staff/queue': {
      get: { summary: 'Scoped staff queue sorted by priority/SLA', tags: ['Staff'] },
    },
    '/staff/assignees': { get: { summary: 'Scoped assignee directory', tags: ['Staff'] } },
    '/staff/bulk-assign': { post: { summary: 'Bulk assign up to 25 issues', tags: ['Staff'] } },
    '/notifications': {
      get: { summary: 'Paginated caller notifications', tags: ['Notifications'] },
    },
    '/notifications/{id}/read': {
      patch: { summary: 'Mark single notification read', tags: ['Notifications'] },
    },
    '/notifications/read-all': {
      post: { summary: 'Mark all unread notifications read', tags: ['Notifications'] },
    },
    '/analytics/hotspots': { get: { summary: 'Cached geographic hotspots', tags: ['Analytics'] } },
    '/analytics/summary': { get: { summary: 'Cached public summary totals', tags: ['Analytics'] } },
    '/admin/analytics/overview': {
      get: { summary: 'Scoped $facet analytics dashboard', tags: ['Admin'] },
    },
    '/admin/analytics/export.csv': {
      get: { summary: 'Formula-safe sanitized CSV export', tags: ['Admin'] },
    },
    '/admin/config/scoring': {
      get: { summary: 'Read priority & duplicate config (SUPER_ADMIN)', tags: ['Admin'] },
      patch: { summary: 'Update scoring config (audited)', tags: ['Admin'] },
    },
    '/reports': { post: { summary: 'Flag issue or comment for abuse', tags: ['Moderation'] } },
    '/moderation/queue': {
      get: { summary: 'List abuse flags (MODERATOR/SUPER_ADMIN)', tags: ['Moderation'] },
    },
    '/moderation/{id}/decision': {
      post: { summary: 'Dismiss, hide, restore, or suspend user', tags: ['Moderation'] },
    },
    '/open311/v2/services.json': {
      get: { summary: 'Open311 GeoReport v2 service codes', tags: ['Open311'] },
    },
    '/open311/v2/requests.json': {
      get: { summary: 'Open311 GeoReport v2 public requests', tags: ['Open311'] },
    },
    '/open311/v2/requests/{id}.json': {
      get: { summary: 'Single Open311 GeoReport v2 request', tags: ['Open311'] },
    },
  },
} as const;
