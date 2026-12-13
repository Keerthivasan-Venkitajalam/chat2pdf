// The web version of the data export page runs the same code as the extension, with the two
// extension features it uses provided by the page: file addresses, and saved settings.
const KEY = 'chat2pdf';

function saved(): Record<string, unknown> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {}; // storage can be blocked; settings then last until the page closes
  }
}

Object.assign(globalThis, {
  browser: {
    runtime: { getURL: (path: string) => new URL(path.replace(/^\//, ''), document.baseURI).href },
    storage: {
      local: {
        get: async (key: string) => ({ [key]: saved()[key] }),
        set: async (values: Record<string, unknown>) => {
          try {
            localStorage.setItem(KEY, JSON.stringify({ ...saved(), ...values }));
          } catch {
            // see above
          }
        },
      },
    },
  },
});
