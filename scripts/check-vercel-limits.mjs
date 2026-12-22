#!/usr/bin/env node
/**
 * Fails the build if this repo would go past Vercel Hobby (free) plan limits.
 * Runs first in scripts/build-vercel-production.mjs and in CI (security-check.yml).
 * Limits: https://vercel.com/docs/limits — update HOBBY below if the plan changes.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

export const HOBBY = {
  maxFunctions: 12, // Serverless Functions per deployment
  maxCronJobs: 100, // cron jobs per project
  maxDurationSeconds: 300, // per function (fluid compute)
};

/** Every file under api/ that Vercel turns into a function (skips _-prefixed paths and tests). */
export function listFunctions(apiDir) {
  const out = [];
  const walk = dir => {
    for (const name of readdirSync(dir)) {
      if (name.startsWith('_') || name.startsWith('.')) continue;
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(ts|js|mjs|cjs)$/.test(name) && !/\.(test|spec)\./.test(name) && !name.endsWith('.d.ts')) out.push(full);
    }
  };
  walk(apiDir);
  return out;
}

/** Hobby crons may run at most once a day: minute and hour must be single fixed numbers. */
export const isDailyOrLess = schedule => {
  const [minute, hour] = schedule.trim().split(/\s+/);
  return /^\d+$/.test(minute ?? '') && /^\d+$/.test(hour ?? '');
};

export function checkLimits(rootDir) {
  const errors = [];
  const fns = listFunctions(join(rootDir, 'api'));
  if (fns.length > HOBBY.maxFunctions) {
    errors.push(`${fns.length} serverless functions in api/ (Hobby max ${HOBBY.maxFunctions}). Route new endpoints through an existing function (e.g. ?job=) or put helpers under api/_lib/.\n  ${fns.map(f => relative(rootDir, f)).join('\n  ')}`);
  }

  const vercel = JSON.parse(readFileSync(join(rootDir, 'vercel.json'), 'utf8'));
  const crons = vercel.crons ?? [];
  if (crons.length > HOBBY.maxCronJobs) errors.push(`${crons.length} cron jobs (Hobby max ${HOBBY.maxCronJobs}).`);
  for (const c of crons) {
    if (!isDailyOrLess(c.schedule)) errors.push(`Cron ${c.path} "${c.schedule}" runs more than once a day (Hobby allows once a day).`);
  }
  for (const [pattern, cfg] of Object.entries(vercel.functions ?? {})) {
    if ((cfg.maxDuration ?? 0) > HOBBY.maxDurationSeconds) errors.push(`vercel.json functions["${pattern}"].maxDuration ${cfg.maxDuration}s > ${HOBBY.maxDurationSeconds}s.`);
  }
  for (const f of fns) {
    const m = readFileSync(f, 'utf8').match(/maxDuration\s*:\s*(\d+)/);
    if (m && Number(m[1]) > HOBBY.maxDurationSeconds) errors.push(`${relative(rootDir, f)} maxDuration ${m[1]}s > ${HOBBY.maxDurationSeconds}s.`);
  }
  return { errors, functionCount: fns.length, cronCount: crons.length };
}

if (process.argv[1]?.endsWith('check-vercel-limits.mjs')) {
  const { errors, functionCount, cronCount } = checkLimits(process.cwd());
  if (errors.length) {
    console.error(`Vercel Hobby limits exceeded:\n- ${errors.join('\n- ')}`);
    process.exit(1);
  }
  console.log(`Vercel Hobby limits OK: ${functionCount}/${HOBBY.maxFunctions} functions, ${cronCount}/${HOBBY.maxCronJobs} crons, all daily.`);
}
