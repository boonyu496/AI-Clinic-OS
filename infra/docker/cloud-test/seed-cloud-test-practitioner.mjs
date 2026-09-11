/**
 * Synthetic-only Medplum Practitioner seed for ACI-0162 / ACI-0171.
 * Reads client credentials from the Integration container environment.
 * Prints one JSON object with ids only. Does not print secrets or tokens.
 * Identity qualification MUST bind practitionerRoleId as PractitionerRole/{id}.
 * Binding Practitioner/{practitionerId} fails closed for clinical history.
 */
const baseUrl = (
  process.env.MEDPLUM_BASE_URL || "http://medplum-server:8103/"
).replace(/\/?$/, "/");
const clientId = process.env.MEDPLUM_CLIENT_ID;
const clientSecret = process.env.MEDPLUM_CLIENT_SECRET;
if (!clientId || !clientSecret || clientId === "pending") {
  throw new Error("medplum client env missing");
}

const tokenResponse = await fetch(new URL("oauth2/token", baseUrl), {
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({
    grant_type: "client_credentials",
    client_id: clientId,
    client_secret: clientSecret,
  }),
});
const tokenJson = await tokenResponse.json();
if (!tokenResponse.ok || !tokenJson.access_token) {
  throw new Error(`client_credentials HTTP ${tokenResponse.status}`);
}

async function fhirCreate(resource) {
  const response = await fetch(
    new URL(`fhir/R4/${resource.resourceType}`, baseUrl),
    {
      method: "POST",
      headers: {
        "content-type": "application/fhir+json",
        authorization: `Bearer ${tokenJson.access_token}`,
      },
      body: JSON.stringify(resource),
    },
  );
  const body = await response.json();
  if (!response.ok) {
    throw new Error(`FHIR ${resource.resourceType} HTTP ${response.status}`);
  }
  return body;
}

const practitioner = await fhirCreate({
  resourceType: "Practitioner",
  name: [{ text: "Synthetic Cloud Test Physician" }],
});
const practitionerRole = await fhirCreate({
  resourceType: "PractitionerRole",
  practitioner: { reference: `Practitioner/${practitioner.id}` },
  code: [
    {
      coding: [
        {
          system: "http://terminology.hl7.org/CodeSystem/practitioner-role",
          code: "doctor",
        },
      ],
    },
  ],
});

process.stdout.write(
  `${JSON.stringify({
    practitionerId: practitioner.id,
    practitionerRoleId: practitionerRole.id,
  })}\n`,
);
