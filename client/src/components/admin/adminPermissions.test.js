import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { ALL_PERMISSIONS } from './adminPermissions.js';

const routes = fileURLToPath(new URL('../../../../server/src/routes/', import.meta.url));

it('offers every permission that a server route asks for', () => {
  const required = readdirSync(routes)
    .filter((name) => name.endsWith('.routes.js'))
    .flatMap((name) => [...readFileSync(routes + name, 'utf8').matchAll(/requirePermission\('([^']+)'\)/g)].map((match) => match[1]));

  expect(required.length).toBeGreaterThan(0);
  expect([...new Set(required)].filter((permission) => !ALL_PERMISSIONS.includes(permission))).toEqual([]);
});
