// The one-click setup. The page downloads Stratos-Setup.cmd with this website's address and the Git repository filled
// in, so the file always points at the Stratos it came from. Double-clicking it once sets up everything else.

// The repository the setup file downloads. Set VITE_REPO_URL in the hosting settings to point at another one.
export const REPO_URL = import.meta.env.VITE_REPO_URL || 'https://github.com/v-shivaramakrish-ns/AIHUB.git';

// The values end up inside a Windows command file, so only plain addresses are accepted: no spaces, quotes, &, | or %.
const SAFE_REPO = /^https:\/\/[A-Za-z0-9.-]+(:\d+)?(\/[A-Za-z0-9._~-]+)+\/?$/;
const SAFE_SITE = /^https?:\/\/[A-Za-z0-9.-]+(:\d+)?$/;

/**
 * Downloads Stratos-Setup.cmd. `repo` and `website` replace the defaults (the build-time repository and this page's
 * address), for example when the Admin Console offers a setup file for the repository it has just saved.
 * Throws a readable message when the file cannot be fetched or an address is not a plain https address.
 */
export async function downloadSetup({ repo, website } = {}) {
  const repoUrl = String(repo || REPO_URL).trim();
  const site = String(website || window.location.origin).trim().replace(/\/+$/, '');
  if (!SAFE_REPO.test(repoUrl)) throw new Error('The repository address must be a plain https address, for example https://github.com/owner/repo.git');
  if (!SAFE_SITE.test(site)) throw new Error('The website address must be a plain address, for example https://stratos-scc.vercel.app');
  const res = await fetch('/Stratos-Setup.cmd', { cache: 'no-store' });
  if (!res.ok) throw new Error('The setup file is not available right now. Try again in a minute.');
  const text = (await res.text()).replaceAll('__REPO__', repoUrl).replaceAll('__WEBSITE__', site).replaceAll('__SHEET__', '');
  const url = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Stratos-Setup.cmd';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
