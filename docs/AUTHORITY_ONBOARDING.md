# Authority Onboarding Kit

Use this checklist when onboarding a real municipal ward, panchayat, housing society (RWA), or college campus estate office onto CivicConnect.

> Keep the **independent platform** disclosure visible everywhere unless a signed government MOU authorizes official labeling.

## First administrator

1. Deploy the dashboard update. Sign in with an active, verified citizen account and copy **Account ID** from **Account & Sessions** at `/account`.
2. In the API service's environment, set `BOOTSTRAP_ADMIN_USER_ID` to that exact ID. Restart the service. On Render, save and deploy the change. Keep the value out of the repository and browser build.
3. Check the server log for `Admin bootstrap` and `admin created`. Startup skips the grant if a non-deleted super admin exists. An invalid, inactive or unverified account cannot receive the grant.
4. Remove the variable and redeploy. The role persists in MongoDB. Sign in again and open **Admin dashboard** at `/admin`.

## Dashboard workflow

1. Open **Manage authorities → Service areas** as a super admin. Select existing parents or add areas in order from state to district to city to ward. Each child needs an existing parent at the preceding level.
   - Paste GeoJSON or open a file up to 1 MiB. Use a Polygon or MultiPolygon, a Feature containing one of these geometries, or a FeatureCollection with exactly one Feature. Record the source, licence and version.
   - Choose **Preview boundary**. Check the outline, coordinates, code and parent against your source. The local preview checks format and size. It cannot establish jurisdiction or confirm that the shape lies entirely within its parent.
   - **Save this service area** submits the geometry and form fields. The final JSON request must fit within 100 KiB. File properties are excluded.
2. Under **Add authority**, select the narrowest applicable area. The entire selected area is eligible for routing. Choose categories and a resolution target. Leave the status at **Invited** while confirming participation.
3. Add **Departments** and their categories. A super admin can use **Staff access** to assign verified citizens to the authority as staff or managers. Choose **Citizen** to revoke that role. Disabling a directory entry stops new routing and does not revoke existing staff roles.
4. Use **Check routing** with a public landmark and a category. This sends a read request to the API without creating a report. Check both sides of a service boundary and review any other matching authorities. An invited authority cannot receive official routing.
5. After confirming participation, use **Edit** to set the status to **Active** and keep the entry enabled. Check routing again and verify the selected department. Existing public records retain their original routing.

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
