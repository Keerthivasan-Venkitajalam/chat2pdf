// Chrome Web Store policy: before an extension handles user data, even without sending it anywhere,
// it must say in its own interface what it reads and why, and get a clear yes. The popup asks once;
// every way of reading a chat checks the answer.

/** Raise this when what the extension reads or does with it changes, to ask again. */
const VERSION = 1;

export const CONSENT_NEEDED = 'Open Chat2PDF from the toolbar once and agree to how it works. Then try again.';

export async function hasConsent(): Promise<boolean> {
  const { consent } = await browser.storage.local.get('consent');
  return consent === VERSION;
}

export const giveConsent = (): Promise<void> => browser.storage.local.set({ consent: VERSION });
