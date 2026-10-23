// Google People API client for contact sync

export interface ContactInput {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  nickname?: string;
  birthday?: string; // ISO date YYYY-MM-DD
}

export interface PersonResource {
  resourceName: string;
  etag?: string;
  names?: Array<{ givenName?: string; familyName?: string }>;
  emailAddresses?: Array<{ value: string }>;
  phoneNumbers?: Array<{ value: string }>;
  birthdays?: Array<{ date?: { year?: number; month?: number; day?: number } }>;
}

export const CONTACT_READ_MASK = "names,emailAddresses,phoneNumbers,birthdays";

const PEOPLE_API_MAX_ATTEMPTS = 3;
const PEOPLE_API_RETRY_BASE_DELAY_MS = 1000;
const PEOPLE_API_RETRY_MAX_DELAY_MS = 10_000;
const RETRYABLE_PEOPLE_API_STATUSES = new Set([429, 500, 502, 503, 504]);
const IDEMPOTENT_PEOPLE_API_METHODS = new Set(["GET", "HEAD", "PUT", "DELETE", "OPTIONS"]);

type FetchInput = Parameters<typeof fetch>[0];
type FetchInit = Parameters<typeof fetch>[1];

/**
 * Find or create a contact group by name.
 * Returns the group's resourceName.
 */
export async function findOrCreateContactGroup(accessToken: string, name: string): Promise<string> {
  // List existing groups
  const listResponse = await fetchPeopleApi("https://people.googleapis.com/v1/contactGroups?pageSize=100", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!listResponse.ok) {
    const error = await listResponse.text();
    throw new Error(`Failed to list contact groups: ${error}`);
  }

  const listData = await listResponse.json();
  const existing = (listData.contactGroups ?? []).find(
    (g: { name: string; resourceName: string; groupType: string }) =>
      g.name === name && g.groupType === "USER_CONTACT_GROUP",
  );

  if (existing) return existing.resourceName;

  // Create new group
  const createResponse = await fetchPeopleApi("https://people.googleapis.com/v1/contactGroups", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ contactGroup: { name } }),
  });

  if (!createResponse.ok) {
    const error = await createResponse.text();
    throw new Error(`Failed to create contact group: ${error}`);
  }

  const created = await createResponse.json();
  return created.resourceName;
}

/**
 * Search for an existing contact by email.
 */
export async function searchContactByEmail(accessToken: string, email: string): Promise<string | null> {
  const params = new URLSearchParams({
    query: email,
    readMask: "emailAddresses",
    pageSize: "5",
  });

  const response = await fetchPeopleApi(`https://people.googleapis.com/v1/people:searchContacts?${params}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Failed to search contacts by email (${response.status}): ${errorText}`);
  }

  const data = await response.json();
  const match = (data.results ?? []).find((r: { person: PersonResource }) =>
    r.person.emailAddresses?.some((e: { value: string }) => e.value.toLowerCase() === email.toLowerCase()),
  );

  return match?.person.resourceName ?? null;
}

/**
 * Search for an existing contact by phone number.
 */
export async function searchContactByPhone(accessToken: string, phone: string): Promise<string | null> {
  const params = new URLSearchParams({
    query: phone,
    readMask: "phoneNumbers",
    pageSize: "5",
  });

  const response = await fetchPeopleApi(`https://people.googleapis.com/v1/people:searchContacts?${params}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Failed to search contacts by phone (${response.status}): ${errorText}`);
  }

  const data = await response.json();
  const normalizedPhone = phone.replace(/\D/g, "");
  const match = (data.results ?? []).find((r: { person: PersonResource }) =>
    r.person.phoneNumbers?.some((p) => p.value.replace(/\D/g, "") === normalizedPhone),
  );

  return match?.person.resourceName ?? null;
}

/**
 * Get a single contact by resourceName.
 */
export async function getContact(accessToken: string, resourceName: string): Promise<PersonResource | null> {
  const params = new URLSearchParams({ personFields: CONTACT_READ_MASK });
  const response = await fetchPeopleApi(`https://people.googleapis.com/v1/${resourceName}?${params}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!response.ok) {
    // 404 means the contact was deleted from Google — return null to trigger re-creation
    if (response.status === 404) return null;
    const errorText = await response.text();
    throw new Error(`Failed to get contact (${response.status}): ${errorText}`);
  }
  return response.json();
}

/**
 * Create a single contact.
 */
export async function createContact(accessToken: string, contact: ContactInput): Promise<{ resourceName: string }> {
  const body: Record<string, unknown> = {
    names: [{ givenName: contact.firstName, familyName: contact.lastName }],
    emailAddresses: [{ value: contact.email, type: "other" }],
  };

  if (contact.phone) {
    body.phoneNumbers = [{ value: contact.phone, type: "mobile" }];
  }

  if (contact.nickname) {
    body.nicknames = [{ value: contact.nickname, type: "DEFAULT" }];
  }

  if (contact.birthday) {
    const [year, month, day] = contact.birthday.split("-").map(Number);
    body.birthdays = [{ date: { year, month, day } }];
  }

  const response = await fetchPeopleApi("https://people.googleapis.com/v1/people:createContact", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Failed to create contact: ${error}`);
  }

  const data = await response.json();
  return { resourceName: data.resourceName };
}

/**
 * Update an existing contact.
 */
export async function updateContact(
  accessToken: string,
  resourceName: string,
  contact: ContactInput,
  etag: string,
): Promise<void> {
  const body: Record<string, unknown> = {
    etag,
    names: [{ givenName: contact.firstName, familyName: contact.lastName }],
    emailAddresses: [{ value: contact.email, type: "other" }],
  };

  if (contact.phone) {
    body.phoneNumbers = [{ value: contact.phone, type: "mobile" }];
  }

  if (contact.birthday) {
    const [year, month, day] = contact.birthday.split("-").map(Number);
    body.birthdays = [{ date: { year, month, day } }];
  }

  // Note: nicknames are set on create but not updated here — add to updateFields if needed
  const updateFields = "names,emailAddresses,phoneNumbers,birthdays";
  const params = new URLSearchParams({ updatePersonFields: updateFields });

  const response = await fetchPeopleApi(`https://people.googleapis.com/v1/${resourceName}:updateContact?${params}`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Failed to update contact: ${error}`);
  }
}

/**
 * Delete a contact by resourceName.
 */
export async function deleteContact(accessToken: string, resourceName: string): Promise<void> {
  const response = await fetchPeopleApi(`https://people.googleapis.com/v1/${resourceName}:deleteContact`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Failed to delete contact: ${error}`);
  }
}

/**
 * Add contacts to a contact group.
 */
export async function addContactsToGroup(
  accessToken: string,
  groupResourceName: string,
  contactResourceNames: string[],
): Promise<void> {
  if (contactResourceNames.length === 0) return;

  const response = await fetchPeopleApi(`https://people.googleapis.com/v1/${groupResourceName}/members:modify`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      resourceNamesToAdd: contactResourceNames,
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Failed to add contacts to group: ${error}`);
  }
}

async function fetchPeopleApi(input: FetchInput, init?: FetchInit): Promise<Response> {
  const method = init?.method ?? "GET";
  let attempt = 1;

  while (true) {
    let response: Response;
    try {
      response = await fetch(input, init);
    } catch (error) {
      if (!shouldRetryPeopleApiError(method) || attempt === PEOPLE_API_MAX_ATTEMPTS) {
        throw error;
      }

      await sleep(getPeopleApiRetryDelayMs(null, attempt));
      attempt++;
      continue;
    }

    if (!shouldRetryPeopleApiResponse(response, method) || attempt === PEOPLE_API_MAX_ATTEMPTS) {
      return response;
    }

    await response.body?.cancel().catch(() => undefined);
    await sleep(getPeopleApiRetryDelayMs(response, attempt));
    attempt++;
  }
}

function shouldRetryPeopleApiResponse(response: Response, method = "GET"): boolean {
  if (!RETRYABLE_PEOPLE_API_STATUSES.has(response.status)) {
    return false;
  }

  if (response.status === 429) {
    return true;
  }

  return IDEMPOTENT_PEOPLE_API_METHODS.has(method.toUpperCase());
}

function shouldRetryPeopleApiError(method: string): boolean {
  return IDEMPOTENT_PEOPLE_API_METHODS.has(method.toUpperCase());
}

function getPeopleApiRetryDelayMs(response: Response | null, attempt: number): number {
  const retryAfter = response ? parseRetryAfterMs(response.headers.get("retry-after")) : null;
  if (retryAfter !== null) {
    return Math.min(retryAfter, PEOPLE_API_RETRY_MAX_DELAY_MS);
  }

  const baseDelay = PEOPLE_API_RETRY_BASE_DELAY_MS * 2 ** (attempt - 1);
  const jitter = Math.random() * baseDelay * 0.5;
  return Math.min(baseDelay + jitter, PEOPLE_API_RETRY_MAX_DELAY_MS);
}

function parseRetryAfterMs(value: string | null): number | null {
  if (!value) {
    return null;
  }

  const seconds = Number(value);
  if (Number.isFinite(seconds)) {
    return Math.max(0, seconds * 1000);
  }

  const dateMs = Date.parse(value);
  if (Number.isNaN(dateMs)) {
    return null;
  }

  return Math.max(0, dateMs - Date.now());
}

async function sleep(delayMs: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, delayMs));
}
