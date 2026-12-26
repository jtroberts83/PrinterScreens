'use strict';
// Updates from the project's GitHub releases, installed in place (the same scheme as AI 3D Print Advisor Studio).
//
// check():   the newest published release, and the CHANGELOG sections newer than the running version.
// install(): download that release's zip into the app's own folder, check its SHA-256 against SHA256SUMS.txt (attached
//            by the release workflow once its ClamAV virus scan has finished: no checksum yet = not installed yet),
//            unpack it beside the running copy (app-update\), then hand over to a small script that waits for the
//            app to close, swaps the folders, and starts the program again.
// Why in place: the folder, the program's path and the launcher stay the same, so Windows doesn't treat it as a new
// download (no SmartScreen warning: files the app downloads itself carry no "from the internet" mark), "Start with
// this computer" keeps pointing at the right program, and the firewall rule (it is for our port) stays.
// Settings, printers and photos live in the Windows user profile (%APPDATA%), not in the app folder, so an update
// never touches them. Nothing is sent to GitHub but plain requests for the public release information.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, execFile } = require('node:child_process');

const REPO = 'jtroberts83/PrinterScreens';
const TITLE = 'Printer Screens';
const UPDATE_SCRIPT = 'apply-update.cmd';   // the update hand-over script, next to the app
const UA = { 'User-Agent': 'PrinterScreens-updater', Accept: 'application/vnd.github+json' };

const parts = (v) => String(v || '').replace(/^v/i, '').split(/[.-]/).slice(0, 3).map((n) => parseInt(n, 10) || 0);
function newer(a, b) { const x = parts(a), y = parts(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; }

async function getJson(fetch, url) {
  const r = await fetch(url, { headers: UA, cache: 'no-store' });
  if (!r.ok) throw new Error(r.status === 403 ? 'GitHub is limiting requests right now. Try again in an hour.' : `GitHub answered ${r.status}.`);
  return r.json();
}

// The CHANGELOG.md sections for versions after `current` (newest first): [{ version, text }]
function changesSince(changelog, current) {
  const out = [];
  let cur = null;
  for (const line of String(changelog).split(/\r?\n/)) {
    const h = /^##\s+v?(\d+\.\d+\.\d+)/.exec(line);
    if (h) { cur = newer(h[1], current) ? { version: h[1], text: '' } : null; if (cur) out.push(cur); continue; }
    if (cur) cur.text += line + '\n';
  }
  return out.map((s) => ({ ...s, text: s.text.trim() }));
}

const winZip = (rel) => (rel.assets || []).find((a) => /-(windows|win-x64)\.zip$/i.test(a.name) && !/source/i.test(a.name));
// The newest release by version number: every published (non-draft, non-pre-release) release with a Windows
// download is a candidate, so an update always goes straight to the newest one.
async function newestRelease(fetch) {
  let list = [];
  try { list = await getJson(fetch, `https://api.github.com/repos/${REPO}/releases?per_page=30`); } catch { /* try "latest" below */ }
  const ok = (Array.isArray(list) ? list : []).filter((r) => r && !r.draft && !r.prerelease && r.tag_name && winZip(r));
  let best = ok.reduce((m, r) => (!m || newer(r.tag_name, m.tag_name) ? r : m), null);
  try { const l = await getJson(fetch, `https://api.github.com/repos/${REPO}/releases/latest`); if (l && l.tag_name && (!best || newer(l.tag_name, best.tag_name))) best = l; }
  catch (e) { if (!best && !/404/.test(e.message)) throw e; }
  return best || {};
}

async function check({ fetch, current }) {
  const rel = await newestRelease(fetch);
  const latest = String(rel.tag_name || '').replace(/^v/i, '');
  const zip = winZip(rel);
  const sums = (rel.assets || []).find((a) => /^SHA256SUMS/i.test(a.name));
  const info = { current, latest, available: !!latest && newer(latest, current), page: rel.html_url || `https://github.com/${REPO}/releases`, publishedAt: rel.published_at,
    zip: zip ? { name: zip.name, url: zip.browser_download_url, size: zip.size } : null, sumsUrl: sums ? sums.browser_download_url : null, notes: [] };
  if (!info.available) return info;
  try {
    const r = await fetch(`https://raw.githubusercontent.com/${REPO}/${rel.tag_name}/CHANGELOG.md`, { headers: { 'User-Agent': UA['User-Agent'] }, cache: 'no-store' });
    if (r.ok) info.notes = changesSince(await r.text(), current);
  } catch { /* the release text below */ }
  if (!info.notes.length && rel.body) info.notes = [{ version: latest, text: String(rel.body).trim() }];
  return info;
}

// Where this copy lives: <folder>\Printer Screens.exe (the launcher) and <folder>\app\ (Electron). null when it isn't
// laid out like a release (running from source, or a folder from before 0.5.0): then updates are downloaded by hand.
function installLayout(execPath, title = TITLE) {
  const appDir = path.dirname(execPath);
  if (path.basename(appDir).toLowerCase() !== 'app') return null;
  const root = path.dirname(appDir);
  const launcher = path.join(root, `${title}.exe`);
  if (!fs.existsSync(launcher)) return null;
  return { root, appDir, launcher };
}

async function download(fetch, url, dest, onProgress) {
  const r = await fetch(url, { headers: { 'User-Agent': UA['User-Agent'] } });
  if (!r.ok || !r.body) throw new Error(`The download failed (${r.status}).`);
  const total = +r.headers.get('content-length') || 0;
  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(dest);
  let got = 0;
  const reader = r.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      hash.update(value); got += value.length;
      if (!out.write(Buffer.from(value))) await new Promise((res) => out.once('drain', res));
      if (onProgress) onProgress(total ? got / total : 0);
    }
  } finally { await new Promise((res) => out.end(res)); }
  return hash.digest('hex');
}

// Windows' own tar (bsdtar, in every Windows 10/11) unpacks zips; it refuses absolute paths and ".." by default
function unzip(zipPath, dir) {
  const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  return new Promise((ok, bad) => execFile(tar, ['-xf', zipPath, '-C', dir], { windowsHide: true, timeout: 10 * 60e3 }, (e) => (e ? bad(new Error('The download couldn\u2019t be unpacked.')) : ok())));
}

// After unpacking into `tmp`: the folder that holds app\ (a zip may have one wrapper folder around everything)
function releaseTop(tmp, exeName) {
  if (fs.existsSync(path.join(tmp, 'app', exeName))) return tmp;
  const dirs = fs.readdirSync(tmp, { withFileTypes: true }).filter((d) => d.isDirectory());
  if (dirs.length === 1 && fs.existsSync(path.join(tmp, dirs[0].name, 'app', exeName))) return path.join(tmp, dirs[0].name);
  return null;
}

async function install({ fetch, info, execPath, title = TITLE, pid, onProgress }) {
  const L = installLayout(execPath, title);
  if (!L) throw new Error('This copy isn\u2019t in a release folder, so it can\u2019t update itself. Download the new version from the release page.');
  if (!info || !info.zip) throw new Error('The new release has no Windows download yet. Try again in a few minutes.');
  if (!info.sumsUrl) throw new Error('The new release is still being virus-scanned on GitHub (it takes a few minutes after publishing). Try again shortly.');
  // write access to the folder (e.g. not under Program Files)
  const probe = path.join(L.root, '.update-write-test');
  try { await fsp.writeFile(probe, 'ok'); await fsp.unlink(probe); }
  catch { throw new Error(`The app can\u2019t write to its folder (${L.root}), so it can\u2019t update itself. Move the folder somewhere you own (e.g. Documents), or download the new version by hand.`); }

  const sumsText = await (await fetch(info.sumsUrl, { headers: { 'User-Agent': UA['User-Agent'] }, cache: 'no-store' })).text();
  const want = (sumsText.split(/\r?\n/).map((l) => /^([0-9a-f]{64})\s+\*?(.+)$/i.exec(l.trim())).find((m) => m && m[2].trim() === info.zip.name) || [])[1];
  if (!want) throw new Error('The release\u2019s checksum list doesn\u2019t include the download, so it wasn\u2019t installed.');

  const zipPath = path.join(L.root, 'update-download.zip');
  const got = await download(fetch, info.zip.url, zipPath, (p) => onProgress && onProgress('download', p));
  if (got.toLowerCase() !== want.toLowerCase()) { await fsp.rm(zipPath, { force: true }); throw new Error('The download didn\u2019t match the release\u2019s checksum, so it wasn\u2019t installed. Try again.'); }

  // unpack into update-tmp\, then: app\ -> app-update\, the launcher -> <program>.exe.new, everything else -> update-extra\
  onProgress && onProgress('unpack', 0);
  const exeName = `${title}.exe`;
  const tmp = path.join(L.root, 'update-tmp'), stage = path.join(L.root, 'app-update'), extra = path.join(L.root, 'update-extra');
  for (const d of [tmp, stage, extra]) await fsp.rm(d, { recursive: true, force: true });
  await fsp.mkdir(tmp, { recursive: true });
  try {
    await unzip(zipPath, tmp);
    const top = releaseTop(tmp, exeName);
    if (!top) throw new Error('The download doesn\u2019t look like this app, so it wasn\u2019t installed.');
    await fsp.rename(path.join(top, 'app'), stage);
    for (const e of await fsp.readdir(top, { withFileTypes: true })) {
      const from = path.join(top, e.name);
      if (e.isFile() && e.name.toLowerCase() === exeName.toLowerCase()) await fsp.rename(from, path.join(L.root, `${exeName}.new`));
      else { await fsp.mkdir(extra, { recursive: true }); await fsp.rename(from, path.join(extra, e.name)); }
    }
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
    await fsp.rm(zipPath, { force: true }).catch(() => {});
  }
  onProgress && onProgress('unpack', 1);

  // the hand-over script: wait for this app to close, swap the folders, start the program again
  const q = (p) => `"${p}"`;
  const script = [
    '@echo off', 'setlocal',
    `cd /d ${q(L.root)}`,
    // Windows can't rename the app folder while the app (pid ${pid}) still runs from it, so trying is the wait:
    // retry for up to about 2 minutes, and if it never frees, start the old copy again. (No pipes: a pipe in a
    // script without a console window can hang.)
    'if exist app-old rmdir /s /q app-old',
    'ping -n 3 127.0.0.1 >nul',
    'set /a tries=0',
    ':swap',
    'move app app-old >nul 2>&1',
    'if not exist app goto swapped',
    'set /a tries+=1',
    `if %tries% geq 60 ( start "" ${q(exeName)} & exit /b 1 )`,
    'ping -n 2 127.0.0.1 >nul',
    'goto swap',
    ':swapped',
    'move app-update app >nul',
    'if not exist app move app-old app >nul',
    `if exist ${q(exeName + '.new')} move /y ${q(exeName + '.new')} ${q(exeName)} >nul`,
    'if exist update-extra ( xcopy update-extra . /e /i /y /q >nul & rmdir /s /q update-extra )',
    `start "" ${q(exeName)}`,
    'rmdir /s /q app-old',
    '(goto) 2>nul & del "%~f0"',
  ].join('\r\n');
  const bat = path.join(L.root, UPDATE_SCRIPT);
  await fsp.writeFile(bat, script, 'utf8');
  return { bat, root: L.root };
}

// The hand-over script is run by its fixed name from its own folder, so no path ends up in the command line.
function runHandOver(bat) {
  if (path.basename(bat) !== UPDATE_SCRIPT) throw new Error('unexpected update script');
  // the new copy must start as the app, whatever this process was started with
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn('cmd.exe', ['/d', '/c', '.\\' + UPDATE_SCRIPT], { detached: true, stdio: 'ignore', windowsHide: true, cwd: path.dirname(bat), env });
  child.unref();
}

// What an update leaves behind (the old copy, if it was still locked when the new one started)
function cleanUp(execPath, title = TITLE) {
  const L = installLayout(execPath, title);
  if (!L) return;
  for (const d of ['app-old', 'update-extra', 'update-tmp']) fsp.rm(path.join(L.root, d), { recursive: true, force: true }).catch(() => {});
}

module.exports = { check, install, runHandOver, installLayout, cleanUp, newer, changesSince, newestRelease, releaseTop, winZip, REPO, TITLE };
