import { describe, it, expect } from 'vitest';
import {
  stampedColors,
  eyebrowText,
  sectionTitleText,
  stampedShadow,
  stampedSurface,
  stampedSurfaceSmall,
  stampedPressed,
} from '@/lib/design-tokens';

describe('stampedColors', () => {
  it('exports expected color values', () => {
    expect(stampedColors.yellowBright).toBe('#f5ee2b');
    expect(stampedColors.yellow).toBe('#facc15');
    expect(stampedColors.cardCream).toBe('#fffef5');
    expect(stampedColors.barkOnYellow).toBe('#3b2510');
  });
});

describe('eyebrowText', () => {
  it('has correct typography values', () => {
    expect(eyebrowText.fontSize).toBe(11);
    expect(eyebrowText.fontWeight).toBe('700');
    expect(eyebrowText.textTransform).toBe('uppercase');
    expect(eyebrowText.letterSpacing).toBe(0.9);
  });
});

describe('sectionTitleText', () => {
  it('has correct typography values', () => {
    expect(sectionTitleText.fontSize).toBe(13);
    expect(sectionTitleText.fontWeight).toBe('700');
    expect(sectionTitleText.textTransform).toBe('uppercase');
    expect(sectionTitleText.letterSpacing).toBe(1.3);
  });
});

describe('stampedShadow', () => {
  it('returns default shadow with offset 3', () => {
    const shadow = stampedShadow();
    expect(shadow.shadowOffset).toEqual({ width: 3, height: 3 });
    expect(shadow.shadowOpacity).toBe(1);
    expect(shadow.shadowRadius).toBe(0);
    expect(shadow.elevation).toBe(3);
  });

  it('accepts custom offset', () => {
    const shadow = stampedShadow({ offset: 5 });
    expect(shadow.shadowOffset).toEqual({ width: 5, height: 5 });
    expect(shadow.elevation).toBe(5);
  });

  it('accepts custom elevation override', () => {
    const shadow = stampedShadow({ offset: 3, elevation: 8 });
    expect(shadow.elevation).toBe(8);
  });

  it('accepts custom color', () => {
    const shadow = stampedShadow({ color: '#ff0000' });
    expect(shadow.shadowColor).toBe('#ff0000');
  });
});

describe('stampedSurface', () => {
  it('returns default surface styles', () => {
    const surface = stampedSurface();
    expect(surface.borderWidth).toBe(2);
    expect(surface.backgroundColor).toBe('#fffef5');
    expect(surface.shadowOpacity).toBe(1);
    expect(surface.shadowRadius).toBe(0);
  });

  it('accepts custom background', () => {
    const surface = stampedSurface({ background: '#ffffff' });
    expect(surface.backgroundColor).toBe('#ffffff');
  });

  it('accepts custom borderColor', () => {
    const surface = stampedSurface({ borderColor: '#ff0000' });
    expect(surface.borderColor).toBe('#ff0000');
  });
});

describe('stampedSurfaceSmall', () => {
  it('uses offset 2', () => {
    const surface = stampedSurfaceSmall();
    expect(surface.shadowOffset).toEqual({ width: 2, height: 2 });
    expect(surface.elevation).toBe(2);
  });

  it('accepts custom background', () => {
    const surface = stampedSurfaceSmall({ background: '#fafafa' });
    expect(surface.backgroundColor).toBe('#fafafa');
  });
});

describe('stampedPressed', () => {
  it('returns default offset 2 transform', () => {
    const pressed = stampedPressed();
    expect(pressed.transform).toEqual([{ translateX: 2 }, { translateY: 2 }]);
  });

  it('accepts custom offset', () => {
    const pressed = stampedPressed(4);
    expect(pressed.transform).toEqual([{ translateX: 4 }, { translateY: 4 }]);
  });
});
