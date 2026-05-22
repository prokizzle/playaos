// Google People API client for contact sync

export interface ContactInput {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  nickname?: string;
}

interface PersonResource {
  resourceName: string;
  names?: Array<{ givenName?: string; familyName?: string }>;
  emailAddresses?: Array<{ value: string }>;
}

/**
 * Find or create a contact group by name.
 * Returns the group's resourceName.
 */
export async function findOrCreateContactGroup(accessToken: string, name: string): Promise<string> {
  // List existing groups
  const listResponse = await fetch("https://people.googleapis.com/v1/contactGroups?pageSize=100", {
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
  const createResponse = await fetch("https://people.googleapis.com/v1/contactGroups", {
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

  const response = await fetch(`https://people.googleapis.com/v1/people:searchContacts?${params}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  // Distinguish API failures from "not found" — returning null on a 401/429
  // would cause callers to create duplicate contacts because the missed match
  // looks identical to a clean miss. Mirrors findOrCreateContactGroup above.
  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Failed to search contact by email (${response.status}): ${error}`);
  }

  const data = await response.json();
  const match = (data.results ?? []).find((r: { person: PersonResource }) =>
    r.person.emailAddresses?.some((e: { value: string }) => e.value.toLowerCase() === email.toLowerCase()),
  );

  return match?.person.resourceName ?? null;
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

  const response = await fetch("https://people.googleapis.com/v1/people:createContact", {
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
 * Add contacts to a contact group.
 */
export async function addContactsToGroup(
  accessToken: string,
  groupResourceName: string,
  contactResourceNames: string[],
): Promise<void> {
  if (contactResourceNames.length === 0) return;

  const response = await fetch(`https://people.googleapis.com/v1/${groupResourceName}/members:modify`, {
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
