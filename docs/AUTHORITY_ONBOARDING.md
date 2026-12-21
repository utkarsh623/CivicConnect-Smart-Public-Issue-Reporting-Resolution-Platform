# Authority Onboarding Kit

Use this checklist when onboarding a real municipal ward, panchayat, housing society (RWA), or college campus estate office onto CivicConnect.

> Keep the **independent platform** disclosure visible everywhere unless a signed government MOU authorizes official labeling.

## Step 1 — Add Geography Boundary (`SUPER_ADMIN`)

Create a versioned `GeoUnit` (`STATE`, `DISTRICT`, `CITY`, or `WARD`) with a **counter-clockwise** GeoJSON exterior ring:

```http
POST /api/v1/admin/geo/units
Content-Type: application/json
X-CSRF-Token: <csrf>

{
  "type": "WARD",
  "code": "KA-BLR-W001",
  "name": "Indiranagar Ward (Pilot)",
  "parentId": "<cityGeoUnitId>",
  "source": "Official Ward GIS / Survey",
  "sourceLicence": "GODL-India",
  "version": "2026.1",
  "boundary": {
    "type": "Polygon",
    "coordinates": [[[77.63, 12.97], [77.65, 12.97], [77.65, 12.985], [77.63, 12.985], [77.63, 12.97]]]
  }
}
```

## Step 2 — Register Authority (`STATE_ADMIN` or `SUPER_ADMIN`)

Start with `onboardingStatus: "INVITED"` while training staff, then flip to `"ACTIVE"` when ready to receive routed reports:

```http
POST /api/v1/admin/authorities
Content-Type: application/json
X-CSRF-Token: <csrf>

{
  "name": "Indiranagar Estate Office",
  "type": "MUNICIPAL_CORPORATION",
  "stateName": "Karnataka",
  "geoUnitIds": ["<wardGeoUnitId>"],
  "categories": ["ROADS_POTHOLES", "STREETLIGHTS", "WASTE_SANITATION"],
  "contactEmails": ["triage@example.in"],
  "onboardingStatus": "ACTIVE",
  "defaultSlaHours": 48
}
```

## Step 3 — Create Departments & Assign Roles

1. Add departments via `POST /api/v1/admin/authorities/:id/departments`.
2. Have staff/managers register normal accounts and verify emails.
3. Promote them via `PATCH /api/v1/admin/users/:id/role` (`DEPARTMENT_MANAGER` or `DEPARTMENT_STAFF`) scoped strictly to `authorityId`.
4. Confirm managers can access `/staff`, `/admin`, and live Socket.IO alerts, while citizens cannot access internal notes or status mutations.

## Step 4 — Optional Open311 Interoperability

Municipal CRMs can poll read-only public tickets without credentials or PII exposure:

- `GET /api/v1/open311/v2/services.json`
- `GET /api/v1/open311/v2/requests.json?status=open&service_code=ROADS_POTHOLES`
- `GET /api/v1/open311/v2/requests/CC-2026-000001.json`
