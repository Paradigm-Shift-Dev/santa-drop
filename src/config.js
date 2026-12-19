// Where the high-score service lives. The website talks to its own origin;
// the desktop (Electron) build has no origin of its own, so it uses this address.
export const API_BASE = 'https://santa-drop.santa-drop.workers.dev';
export const REPO_URL = 'https://github.com/Paradigm-Shift-Dev/santa-drop';
// Desktop downloads: files attached to the newest GitHub release.
export const DOWNLOADS = {
  mac: `${REPO_URL}/releases/latest/download/SantaDrop-mac.dmg`,
  win: `${REPO_URL}/releases/latest/download/SantaDrop.exe`,
};
// Shown in the footer. Keep it the same as "version" in package.json.
export const VERSION = '1.2.0';
