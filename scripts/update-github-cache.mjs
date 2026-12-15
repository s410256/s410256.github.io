// Optional, local-only refresh. Production builds always use committed public data.
import { readFile, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const cacheFile = fileURLToPath(new URL('../Content/github-cache.json', import.meta.url));
const repositories = ['s410256/rich-template-1.21.1'];
const saved = await readFile(cacheFile, 'utf8').then(JSON.parse).catch(error => {
  if (error.code === 'ENOENT') return {};
  throw error;
});
let changes = 0;
if (process.argv.includes('--offline')) {
  console.log('Offline: using the checked-in public repository data.');
} else {
  for (const name of repositories) {
    try {
      const response = await fetch('https://api.github.com/repos/' + name, {
        headers:{Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',
          'User-Agent':'Rich-Huang-Public-Profile-Cache'},
        signal: AbortSignal.timeout(8000)
      });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const repo = await response.json();
      if (repo.private || repo.full_name.toLowerCase() !== name.toLowerCase()) throw new Error('unexpected repository');
      const next = {
        ...(repo.language ? {language:repo.language} : {}),
        ...(repo.pushed_at ? {updated:repo.pushed_at.slice(0,10)} : {})
      };
      const key = 'https://github.com/' + name;
      if (JSON.stringify(saved[key]) !== JSON.stringify(next)) { saved[key] = next; changes++; }
    } catch (error) { console.warn('GitHub data not refreshed for ' + name + ': ' + error.message + '; keeping the saved copy.'); }
  }
}
if (changes) {
  await writeFile(cacheFile + '.tmp', JSON.stringify(saved, null, 2) + '\n');
  await rename(cacheFile + '.tmp', cacheFile);
}
console.log(changes + ' public GitHub cache record(s) changed.');
