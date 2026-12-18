// Typed chat with people (AI replies). Paste the Apps Script web app URL
// (backend/owner_mode_ai.gs, deployed as a web app) here. While it is the
// placeholder, the talk panel keeps the quick replies and explains that
// typed chat is not connected yet.
export const AI_CHAT_URL = "PASTE_OWNER_MODE_AI_URL_HERE";
export const aiReady = () => /^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/.test(AI_CHAT_URL);
