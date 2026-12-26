"""Build the ready-to-run Windows folder and zip of Printer Screens.

    python tools/build_release.py --electron <Electron's official win32-x64 build, unzipped> --rcedit <rcedit.exe> --out <folder>

Layout (the same as AI 3D Print Advisor Studio, so the app can update itself in place, see lib/updater.js):
    PrinterScreens-win-x64/
        Printer Screens.exe        a small launcher (tools/launcher/Launcher.cs, built with the C# compiler in Windows)
        app/                       Electron, renamed "Printer Screens.exe", with this app in resources/app (a folder, not
                                   an asar: the layer-preview worker thread needs real files)
The zip has no version in its name and no extra folder inside: Windows' "Extract All" makes a folder named after it,
which stays the same from version to version, and releases/latest/download/PrinterScreens-win-x64.zip always gets the
newest. Needs node_modules (npm install) in the source folder; only the app's runtime dependencies are copied.
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TITLE = 'Printer Screens'
EXE = TITLE + '.exe'
NAME = 'PrinterScreens-win-x64'
APP_FILES = ['main.js', 'preload.js', 'screen-preload.js', 'package.json', 'LICENSE', 'README.md', 'CHANGELOG.md', 'lib', 'monitor', 'ui', 'firmware', 'firmware-source']
ICON = os.path.join(ROOT, 'ui', 'icon.ico')
CSC = os.path.join(os.environ.get('WINDIR', r'C:\Windows'), 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')


def runtime_modules(app):
    """The app's runtime dependencies (package.json "dependencies") and theirs, from the source's node_modules."""
    seen, todo = set(), list(json.load(open(os.path.join(ROOT, 'package.json')))['dependencies'])
    while todo:
        name = todo.pop()
        if name in seen: continue
        seen.add(name)
        src = os.path.join(ROOT, 'node_modules', name)
        if not os.path.isdir(src): sys.exit(f'Stopped: node_modules/{name} is missing (run npm install).')
        shutil.copytree(src, os.path.join(app, 'node_modules', name))
        todo += list(json.load(open(os.path.join(src, 'package.json'))).get('dependencies', {}))
    return sorted(seen)


def check_private(app):
    """Nothing personal in what is shipped."""
    for root, _, files in os.walk(app):
        if 'node_modules' in root: continue
        for f in files:
            if not f.endswith(('.js', '.json', '.html', '.css', '.md', '.yaml', '.txt')): continue
            t = open(os.path.join(root, f), encoding='utf-8', errors='ignore').read()
            for bad in [b for b in (os.environ.get('USERNAME', ''), 'C:\\Users\\', 'C:/Users/') if b and len(b) > 3]:
                if bad in t: sys.exit(f'Stopped: "{bad}" found in {os.path.join(root, f)}')


def build_launcher(csc, dst, version):
    """The one program at the top of the folder: starts app/Printer Screens.exe."""
    tmp = tempfile.mkdtemp(prefix='launcher-')
    info = os.path.join(tmp, 'LauncherInfo.cs')
    q = json.dumps   # a valid C# string literal for these plain values
    open(info, 'w', encoding='utf-8').write(
        'using System.Reflection;\n'
        f'[assembly: AssemblyTitle({q(TITLE)})] [assembly: AssemblyProduct({q(TITLE)})]\n'
        '[assembly: AssemblyCompany("JRoberts Elevated Designs")]\n'
        '[assembly: AssemblyCopyright("GPL-3.0, github.com/jtroberts83/PrinterScreens")]\n'
        f'[assembly: AssemblyVersion({q(version)})] [assembly: AssemblyFileVersion({q(version)})]\n'
        f'static class LauncherInfo {{ public const string Title = {q(TITLE)}; public const string Target = {q(EXE)}; }}\n')
    subprocess.run([csc, '/nologo', '/target:winexe', '/optimize+', '/platform:anycpu', f'/out:{dst}', f'/win32icon:{ICON}',
                    '/r:System.Windows.Forms.dll', os.path.join(ROOT, 'tools', 'launcher', 'Launcher.cs'), info], check=True)
    shutil.rmtree(tmp, ignore_errors=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--electron', required=True, help="Electron's official Windows build, unzipped (electron-vX-win32-x64.zip)")
    ap.add_argument('--rcedit', required=True, help='rcedit.exe (github.com/electron/rcedit): the program icon, name and version')
    ap.add_argument('--csc', default=CSC, help='the C# compiler that comes with Windows (.NET Framework 4), for the launcher')
    ap.add_argument('--out', required=True)
    ap.add_argument('--no-zip', action='store_true')
    args = ap.parse_args()
    version = json.load(open(os.path.join(ROOT, 'package.json')))['version']
    top = os.path.join(args.out, NAME)
    if os.path.exists(top): shutil.rmtree(top)
    out = os.path.join(top, 'app')
    shutil.copytree(args.electron, out, ignore=shutil.ignore_patterns('default_app.asar'))
    os.rename(os.path.join(out, 'electron.exe'), os.path.join(out, EXE))
    app = os.path.join(out, 'resources', 'app')
    os.makedirs(app)
    for f in APP_FILES:
        src = os.path.join(ROOT, f)
        if os.path.isdir(src): shutil.copytree(src, os.path.join(app, f), ignore=shutil.ignore_patterns('__pycache__', '*.pyc'))
        elif os.path.exists(src): shutil.copy(src, app)
    mods = runtime_modules(app)
    check_private(app)
    subprocess.run([args.rcedit, os.path.join(out, EXE), '--set-icon', ICON,
                    '--set-version-string', 'FileDescription', TITLE, '--set-version-string', 'ProductName', TITLE,
                    '--set-version-string', 'CompanyName', 'jtroberts83', '--set-version-string', 'LegalCopyright', 'GPL-3.0, github.com/jtroberts83/PrinterScreens',
                    '--set-version-string', 'OriginalFilename', EXE, '--set-version-string', 'InternalName', TITLE,
                    '--set-file-version', version, '--set-product-version', version], check=True)
    build_launcher(args.csc, os.path.join(top, EXE), version)
    print('Built', top, '| modules:', ', '.join(mods))
    if not args.no_zip:
        z = top + '.zip'
        if os.path.exists(z): os.remove(z)
        with zipfile.ZipFile(z, 'w', zipfile.ZIP_DEFLATED) as zf:
            for root, _, files in os.walk(top):
                for f in files:
                    full = os.path.join(root, f)
                    zf.write(full, os.path.relpath(full, top))
        print('Zipped', z, f'{os.path.getsize(z) / 1e6:.0f} MB')


if __name__ == '__main__':
    main()
