// Everything in this app ships to every phone. These checks keep server credentials out of it.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '..');
const SKIPPED = new Set(['node_modules', '.expo', 'dist', 'coverage', 'ios', 'android']);

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return SKIPPED.has(entry.name) ? [] : sourceFiles(path);
    return /\.(?:[cm]?[jt]sx?)$/.test(entry.name) && !entry.name.endsWith('.test.ts') ? [path] : [];
  });
}

describe('the app bundle', () => {
  const files = sourceFiles(root);

  it('has source to check', () => {
    expect(files.length).toBeGreaterThan(5);
  });

  it('never reads an org API key, client secret or session secret', () => {
    for (const path of files) {
      expect(readFileSync(path, 'utf8'), path).not.toMatch(
        /PLAYAOS_API_KEY|CLIENT_SECRET|SESSION_SECRET|pk_live_|X-PlayaOS-Member-Token/,
      );
    }
  });

  it('exposes only EXPO_PUBLIC_* environment variables to the app', () => {
    for (const path of files.filter((file) => !file.endsWith('app.config.ts'))) {
      for (const match of readFileSync(path, 'utf8').matchAll(/process\.env\.([A-Z0-9_]+)/g)) {
        expect(match[1], path).toMatch(/^EXPO_PUBLIC_/);
      }
    }
  });

  it('lists no secret in .env.example', () => {
    const example = readFileSync(join(root, '.env.example'), 'utf8');
    for (const line of example.split('\n').filter((entry) => /^[A-Z]/.test(entry))) {
      expect(line).toMatch(/^EXPO_PUBLIC_/);
    }
  });
});
