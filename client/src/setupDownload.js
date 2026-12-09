// The one-click setup. The page downloads Stratos-Setup.cmd with this website's address and the Git repository filled
// in, so the file always points at the Stratos it came from. Double-clicking it once sets up everything else.

// The repository the setup file downloads. Set VITE_REPO_URL in the hosting settings to point at another one.
export const REPO_URL = import.meta.env.VITE_REPO_URL || 'https://github.com/v-shivaramakrish-ns/AIHUB.git';

/** Downloads Stratos-Setup.cmd for this website. Throws a readable message when the file cannot be fetched. */
export async function downloadSetup() {
  const res = await fetch('/Stratos-Setup.cmd', { cache: 'no-store' });
  if (!res.ok) throw new Error('The setup file is not available right now. Try again in a minute.');
  const text = (await res.text()).replaceAll('__REPO__', REPO_URL).replaceAll('__WEBSITE__', window.location.origin);
  const url = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Stratos-Setup.cmd';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
