/**
 * Whether the console handles exist (window.pw, pwUI, pwAuth, pwTrainerBody, pwCrew): on the dev server, and in a
 * build made for the memory probe (`VITE_DEV_HOOKS=1`, scripts/memProbe.mjs) — never in the deployed build, which
 * sets neither. Self-contained: the Node bundles (npm run check / sim) reach it through the store and have no env.
 */
const env = (import.meta as { env?: Record<string, string | boolean | undefined> }).env;
export const DEV_HOOKS: boolean = !!env?.DEV || env?.VITE_DEV_HOOKS === '1';
