import { describe, expect, it } from 'vitest';

import { CAMP_INFO_LINK_ROWS } from '@/lib/camp-info-links';
import { hexByteOpacity, rgbWithAlpha } from '@/lib/color-alpha';
import { hrefKey } from '@/lib/href-key';
import { memberDisplayInitials } from '@/lib/member-initials';

describe('member shell helpers', () => {
  it('creates member initials from display names', () => {
    expect(memberDisplayInitials('Ada Lovelace')).toBe('AL');
    expect(memberDisplayInitials('  Madonna  ')).toBe('M');
    expect(memberDisplayInitials('   ')).toBe('?');
    expect(memberDisplayInitials(null)).toBe('?');
  });

  it('converts rgb strings and hex byte opacity to rgba strings', () => {
    expect(rgbWithAlpha('rgb(34, 197, 94)', hexByteOpacity('80'))).toBe(
      'rgba(34, 197, 94, 0.5019607843137255)',
    );
    expect(rgbWithAlpha('not-a-rgb', 0.5)).toBe('not-a-rgb');
    expect(hexByteOpacity('FF')).toBe(1);
    expect(() => hexByteOpacity('zz')).toThrow(TypeError);
    expect(() => hexByteOpacity('1')).toThrow(TypeError);
  });

  it('builds stable href keys for string and object routes', () => {
    expect(hrefKey('/(member)/camp-info/attendance' as never)).toBe(
      '/(member)/camp-info/attendance',
    );
    expect(
      hrefKey({
        pathname: '/(member)/member/[id]',
        params: { id: '1' },
      } as never),
    ).toBe('/(member)/member/[id]?{"id":"1"}');
    expect(
      hrefKey({
        pathname: '/(member)/member/[id]',
        params: { tab: 'profile', id: '1' },
      } as never),
    ).toBe('/(member)/member/[id]?{"id":"1","tab":"profile"}');
  });

  it('shares camp-info rows with stable routes', () => {
    expect(CAMP_INFO_LINK_ROWS).toHaveLength(5);
    expect(CAMP_INFO_LINK_ROWS.map((row) => row.route)).toContain(
      '/(member)/camp-info/emergency-contact',
    );
  });
});
