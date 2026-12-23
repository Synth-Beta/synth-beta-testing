// The first Metro compile takes minutes and restarts if a request is cut off, so make one patient request before any test timer runs.
export default async function warm() {
  const origin = 'http://localhost:8090';
  const page = await fetch(origin);
  if (!page.ok) throw new Error(`mobile dev server returned ${page.status}`);
  const bundle = (await page.text()).match(/src="([^"]*entry\.bundle[^"]*)"/)?.[1];
  if (!bundle) throw new Error('no app bundle found in the mobile page');
  const js = await fetch(new URL(bundle.replaceAll('&amp;', '&'), origin));
  if (!js.ok) throw new Error(`mobile app does not compile:\n${(await js.text()).slice(0, 1500)}`);
  await js.arrayBuffer();
}
