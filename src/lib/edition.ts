/**
 * Two sites from this one code:
 *   the Pi edition (default) – people sign in and pay with Pi;
 *   the test edition ("beta") – accounts made by the owner, a spending limit each, its own tables and files.
 * Safe to import anywhere.
 */
export const isBeta = (): boolean => process.env.NEXT_PUBLIC_ZAMIL_EDITION === "beta";

/** This site's own address (server side), without https://. */
export const siteHost = (): string => (isBeta() ? process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() || "zamil-beta.vercel.app" : "zamil-two.vercel.app");
