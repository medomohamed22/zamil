/** Other sites a person connects themselves (remote MCP servers): what the pages and the server share. */
export type SiteNeeds = "signin" | "key" | "none";
export interface SiteRow {
  id: string;
  name: string;
  host: string;
  needs: SiteNeeds;
  status: "new" | "connected" | "expired";
  ask: boolean;
  /** How many tools it has, and how many of them always run without asking. */
  tools: number;
  allowed: number;
}
/** The card in the chat that asks the person to connect. */
export interface SiteCard {
  id: string;
  name: string;
  host: string;
  needs: SiteNeeds;
}
export const SITE_ID = /^st_[0-9a-f]{16}$/;
/** Where a site's sign-in page sends the person back to. */
export const SITE_CALLBACK = "/connected/site";
