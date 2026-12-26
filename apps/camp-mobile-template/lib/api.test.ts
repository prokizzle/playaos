import { describe, expect, it, vi } from 'vitest';

import { createSiteApi, formatDateRange } from './api';
import type { FetchLike } from './auth';

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const camp = {
  camp: {
    id: 'org-1',
    name: 'Example Camp',
    slug: 'example-camp',
    tagline: null,
    description: null,
    logoUrl: null,
  },
  accent: '#c2410c',
  source: 'playaos',
};
const dashboard = {
  year: 2030,
  eventId: 'event-1',
  pendingDocuments: [{ id: 'd1', name: 'Waiver' }],
  hasShelterAssignment: false,
  upcomingShiftCount: 0,
  importantDates: [],
  upcomingMeetings: [],
};

function setup(response: Response | (() => Promise<Response>), token: string | null = 'token-1') {
  const fetchMock = vi.fn<FetchLike>(
    typeof response === 'function' ? response : async () => response,
  );
  const api = createSiteApi({
    siteUrl: 'https://camp.example.org',
    fetch: fetchMock,
    getAccessToken: async () => token,
  });
  return { api, fetchMock };
}

describe('public reads', () => {
  it('loads the camp without a token', async () => {
    const { api, fetchMock } = setup(jsonResponse(camp));
    await expect(api.camp()).resolves.toEqual({ status: 'ok', data: camp });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://camp.example.org/api/app/v1/camp');
    expect(init?.headers).toEqual({ Accept: 'application/json' });
  });

  it('returns the events list', async () => {
    const event = {
      id: 'e1',
      name: 'Build Week',
      status: 'published',
      startDate: null,
      endDate: null,
      timezone: null,
    };
    const { api } = setup(jsonResponse({ events: [event] }));
    await expect(api.events()).resolves.toEqual({
      status: 'ok',
      data: [{ id: 'e1', name: 'Build Week', startDate: null, endDate: null, timezone: null }],
    });
  });

  it('reports an unconfigured site and an unexpected body', async () => {
    await expect(
      setup(jsonResponse({ error: 'not_configured' }, 503)).api.events(),
    ).resolves.toEqual({
      status: 'unconfigured',
    });
    await expect(setup(jsonResponse({ events: 'nope' })).api.events()).resolves.toMatchObject({
      status: 'unavailable',
    });
  });

  it('reports network failures and plain server errors as unavailable', async () => {
    const offline = setup(async () => {
      throw new TypeError('offline');
    });
    await expect(offline.api.events()).resolves.toMatchObject({ status: 'unavailable' });
    await expect(setup(new Response('down', { status: 502 })).api.events()).resolves.toEqual({
      status: 'unavailable',
      message: 'The camp site answered 502.',
    });
    await expect(
      setup(jsonResponse({ error: 'unavailable', message: 'PlayaOS is down' }, 503)).api.events(),
    ).resolves.toEqual({ status: 'unavailable', message: 'PlayaOS is down' });
  });
});

describe('member reads', () => {
  it('sends the access token and returns the member', async () => {
    const member = {
      profileId: 'p1',
      orgId: 'org-1',
      name: null,
      email: 'm@example.org',
      role: 'member',
    };
    const { api, fetchMock } = setup(jsonResponse({ member }));
    await expect(api.me()).resolves.toEqual({ status: 'ok', data: member });
    expect(fetchMock.mock.calls[0][1]?.headers).toEqual({
      Accept: 'application/json',
      Authorization: 'Bearer token-1',
    });
  });

  it('is signed out without a token and never calls the site', async () => {
    const { api, fetchMock } = setup(jsonResponse({}), null);
    await expect(api.me()).resolves.toEqual({ status: 'signed-out' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is unavailable when the token cannot be refreshed', async () => {
    const api = createSiteApi({
      siteUrl: 'https://camp.example.org',
      fetch: vi.fn<FetchLike>(),
      getAccessToken: async () => {
        throw new TypeError('offline');
      },
    });
    await expect(api.me()).resolves.toMatchObject({ status: 'unavailable' });
  });

  it('maps 401 and 403 answers', async () => {
    await expect(setup(jsonResponse({ error: 'unauthorized' }, 401)).api.me()).resolves.toEqual({
      status: 'signed-out',
    });
    await expect(
      setup(jsonResponse({ error: 'forbidden', reason: 'other-camp' }, 403)).api.me(),
    ).resolves.toEqual({ status: 'forbidden', reason: 'other-camp' });
    await expect(setup(new Response('', { status: 403 })).api.me()).resolves.toEqual({
      status: 'forbidden',
      reason: 'not-a-member',
    });
  });

  it('loads the dashboard for an event', async () => {
    const { api, fetchMock } = setup(jsonResponse({ dashboard }));
    const result = await api.dashboard('event 1');
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://camp.example.org/api/app/v1/dashboard?eventId=event%201',
    );
    expect(result).toMatchObject({
      status: 'ok',
      data: { eventId: 'event-1', upcomingShiftCount: 0 },
    });
  });

  it('asks for an event when the camp has several', async () => {
    const candidates = [
      { id: 'e1', name: 'Build Week' },
      { id: 'e2', name: 'Main Event' },
    ];
    const { api, fetchMock } = setup(jsonResponse({ error: 'event_required', candidates }, 409));
    await expect(api.dashboard()).resolves.toEqual({ status: 'event-required', candidates });
    expect(fetchMock.mock.calls[0][0]).toBe('https://camp.example.org/api/app/v1/dashboard');
  });
});

describe('formatDateRange', () => {
  it('formats ranges, single days and missing dates', () => {
    expect(formatDateRange('2030-08-25', '2030-09-02')).toBe('Aug 25 – Sep 2, 2030');
    expect(formatDateRange('2030-08-25', '2030-08-25')).toBe('Aug 25, 2030');
    expect(formatDateRange('2030-08-25', null)).toBe('Aug 25, 2030');
    expect(formatDateRange(null, null)).toBe('Dates to be announced');
    expect(formatDateRange('someday', null)).toBe('someday');
  });
});
