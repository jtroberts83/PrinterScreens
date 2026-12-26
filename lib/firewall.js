'use strict';
// Windows blocks incoming connections until a rule allows them. This checks for our rule and adds it
// (Windows asks the person for permission). It only opens our one port, to the home network.
const { execFile } = require('node:child_process');
const NAME = 'Printer Screens';
const ps = (script, timeout = 60000) => new Promise((ok, bad) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { timeout, windowsHide: true }, (e, out) => (e ? bad(e) : ok(String(out).trim()))));
const rules = (port) => `$ProgressPreference='SilentlyContinue'; Get-NetFirewallRule -DisplayName '${NAME}' -ErrorAction SilentlyContinue | Where-Object { $_.Enabled -eq 'True' -and $_.Action -eq 'Allow' -and $_.Direction -eq 'Inbound' } | Get-NetFirewallPortFilter | Where-Object { $_.LocalPort -eq '${Number(port)}' }`;
async function check(port) { // true, false, or null when it can't tell
  if (process.platform !== 'win32') return null;
  try { return (await ps(`if (${rules(port)}) { 'yes' } else { 'no' }`)) === 'yes'; } catch { return null; }
}
function addScript(port) {
  return `Get-NetFirewallRule -DisplayName '${NAME}' -ErrorAction SilentlyContinue | Remove-NetFirewallRule; New-NetFirewallRule -DisplayName '${NAME}' -Direction Inbound -Action Allow -Protocol TCP -LocalPort ${Number(port)} -Profile Private -RemoteAddress LocalSubnet`;
}
async function add(port) {
  const inner = Buffer.from(addScript(port), 'utf16le').toString('base64');
  try { await ps(`Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -Wait -ArgumentList '-NoProfile','-EncodedCommand','${inner}'`, 180000); } catch { throw new Error('The firewall was not changed. Windows permission was declined or timed out.'); }
  if (await check(port) === false) throw new Error('The firewall rule could not be added. Security software or a work policy may be managing it.');
}
module.exports = { check, add, addScript };
