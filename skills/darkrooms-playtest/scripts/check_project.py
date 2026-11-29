#!/usr/bin/env python3
"""Read-only Dark Rooms file and optional loopback HTTP checks. Standard library only."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import re
import struct
import sys
import urllib.error
import urllib.parse
import urllib.request


RUNTIME = (
    'index.html', 'src/main.js', 'src/classes.js', 'src/boss.js', 'src/arena.js', 'src/retarget.js',
    'src/weapon-grip.js', 'serve.py', 'rosie/roseblox.js',
    'rosebud/game-defaults.js', 'rosebud/game-defaults.css',
)
ASSET = re.compile(r'''["']((?:\./)?(?:assets|vendor|rosebud|rosie)/[^"'\n]+)["']''')
IMPORT = re.compile(r'''(?:\bfrom\s*|(?<![-'"])\bimport\s*(?:\(\s*)?)["']([^"']+)["']''')
HTML_REF = re.compile(r'''(?:src|href)=["']([^"']+)["']''')
CSS_REF = re.compile(r'''url\(\s*["']?([^\s'"\)]+)''')


def sha256(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest() if hasattr(hashlib, 'file_digest') else hashlib.sha256(stream.read()).hexdigest()


def glb_error(path):
    """Check the container/JSON header; animation and rendering still need a browser."""
    try:
        with path.open('rb') as stream:
            header = stream.read(20)
            if len(header) != 20:
                return 'truncated header'
            magic, version, size, json_size, chunk_type = struct.unpack('<4sIIII', header)
            if magic != b'glTF' or version != 2:
                return 'not a glTF 2 binary'
            if size != path.stat().st_size or size % 4:
                return 'declared file size does not match the container'
            if chunk_type != 0x4E4F534A or json_size % 4 or json_size > size - 20:
                return 'invalid JSON chunk'
            document = json.loads(stream.read(json_size))
            if not isinstance(document, dict) or not isinstance(document.get('asset'), dict) or document['asset'].get('version') != '2.0':
                return 'missing glTF 2.0 asset metadata'
    except (OSError, ValueError, UnicodeError, struct.error) as error:
        return str(error)
    return None


class Checks:
    def __init__(self, root):
        self.root = root.resolve()
        self.rows = []
        self.files = set()

    def record(self, name, passed, detail):
        self.rows.append({'check': name, 'passed': bool(passed), 'detail': detail})

    def references(self):
        missing = [name for name in RUNTIME if not (self.root / name).is_file()]
        self.record('Runtime entry files', not missing, ', '.join(missing) if missing else '{} present'.format(len(RUNTIME)))
        if missing:
            return
        self.files.update(RUNTIME)
        html = (self.root / 'index.html').read_text(encoding='utf-8')
        match = re.search(r'''<script\s+type=["']importmap["'][^>]*>(.*?)</script>''', html, re.S)
        try:
            imports = json.loads(match.group(1))['imports'] if match else {}
            if not isinstance(imports, dict) or not imports.get('three') or not imports.get('three/addons/'):
                raise ValueError('missing three/three-addons import map')
        except (ValueError, KeyError, TypeError) as error:
            self.record('Local import map', False, str(error))
            return

        errors = []
        external = []

        def reference(source, url):
            parsed = urllib.parse.urlsplit(url)
            if parsed.scheme or parsed.netloc:
                if parsed.scheme != 'data':
                    external.append('{}: {}'.format(source, url))
                return
            if not parsed.path:
                return
            relative = Path(source).parent / urllib.parse.unquote(parsed.path)
            path = (self.root / relative).resolve()
            if not path.is_relative_to(self.root):
                errors.append('{}: path leaves checkout ({})'.format(source, url))
            elif not path.exists():
                errors.append('{}: missing {}'.format(source, relative))
            elif path.is_file():
                self.files.add(path.relative_to(self.root).as_posix())

        for destination in imports.values():
            reference('index.html', destination)
        self.record('Local import map', not external and not errors,
                    '; '.join(external + errors) if external or errors else '{} local mappings'.format(len(imports)))
        for source in RUNTIME:
            if not source.endswith(('.js', '.html', '.css')):
                continue
            text = (self.root / source).read_text(encoding='utf-8')
            for url in ASSET.findall(text):
                reference('index.html', url)
            if source.endswith('.html'):
                for url in HTML_REF.findall(text):
                    reference(source, url)
            if source.endswith('.css'):
                for url in CSS_REF.findall(text):
                    reference(source, url)
            if source.endswith('.js'):
                for specifier in IMPORT.findall(text):
                    if specifier.startswith('.'):
                        reference(source, specifier)
                    elif specifier in imports:
                        reference('index.html', imports[specifier])
                    else:
                        prefix = next((key for key in imports if key.endswith('/') and specifier.startswith(key)), None)
                        if prefix:
                            reference('index.html', imports[prefix] + specifier[len(prefix):])
                        else:
                            errors.append('{}: unmapped import {}'.format(source, specifier))
        # Include the locally served optional Draco decoder resources as well.
        decoder = self.root / 'vendor/three/examples/jsm/libs/draco/gltf'
        if decoder.is_dir():
            self.files.update(path.relative_to(self.root).as_posix() for path in decoder.iterdir() if path.is_file())
        self.record('Literal runtime references', not errors and not external,
                    '; '.join(sorted(set(errors + external))) if errors or external else '{} local files resolved'.format(len(self.files)))
        models = sorted(name for name in self.files if name.endswith('.glb'))
        malformed = ['{}: {}'.format(name, error) for name in models if (error := glb_error(self.root / name))]
        self.record('GLB containers', bool(models) and not malformed,
                    '; '.join(malformed) if malformed else '{} containers checked (not a rendering test)'.format(len(models)))

    def baseline(self):
        baseline = self.root / '_baseline_rosebud_original'
        manifest = baseline / 'SHA256SUMS'
        if not manifest.is_file():
            self.record('Original baseline checksums', False, 'baseline SHA256SUMS missing')
            return
        errors = []
        count = 0
        for line in manifest.read_text(encoding='utf-8').splitlines():
            if not line.strip():
                continue
            try:
                digest, name = line.split(maxsplit=1)
                path = (baseline / name.lstrip('*')).resolve()
                if not path.is_relative_to(baseline.resolve()) or sha256(path) != digest:
                    errors.append(name)
                count += 1
            except (OSError, ValueError) as error:
                errors.append(str(error))
        self.record('Original baseline checksums', bool(count) and not errors,
                    '; '.join(errors) if errors else '{} unchanged files'.format(count))
        library = Path('rosie/roseblox.js')
        try:
            unchanged = sha256(self.root / library) == sha256(baseline / library)
            self.record('Roseblox library', unchanged, 'matches original' if unchanged else 'differs from original')
        except OSError as error:
            self.record('Roseblox library', False, str(error))

    def http(self, base):
        parsed = urllib.parse.urlsplit(base)
        if (parsed.scheme not in ('http', 'https') or parsed.hostname not in ('localhost', '127.0.0.1', '::1')
                or parsed.username or parsed.password or parsed.query or parsed.fragment or parsed.path not in ('', '/')):
            self.record('Loopback HTTP target', False, 'use the checkout server root at localhost, 127.0.0.1, or ::1')
            return
        base = base.rstrip('/') + '/'

        class NoRedirect(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, request, fp, code, message, headers, newurl):
                return None

        def request(name, method='HEAD', headers=None):
            url = base + urllib.parse.quote(name, safe='/')
            req = urllib.request.Request(url, method=method, headers=headers or {})
            return urllib.request.build_opener(NoRedirect).open(req, timeout=3)

        try:
            expected = (self.root / 'index.html').read_bytes()
            with request('index.html', 'GET') as response:
                same = response.read(len(expected) + 1) == expected
            self.record('HTTP serves this checkout', same, base if same else 'index.html differs from this checkout')
            if not same:
                return
        except (OSError, urllib.error.URLError) as error:
            self.record('HTTP serves this checkout', False, str(error))
            return

        types = {
            '.html': {'text/html'}, '.js': {'text/javascript', 'application/javascript'},
            '.mjs': {'text/javascript', 'application/javascript'}, '.css': {'text/css'},
            '.glb': {'model/gltf-binary'}, '.webp': {'image/webp'}, '.mp3': {'audio/mpeg'},
            '.wasm': {'application/wasm'}, '.woff': {'font/woff'}, '.woff2': {'font/woff2'},
        }

        def head(name):
            try:
                with request(name) as response:
                    mime = response.headers.get_content_type()
                    allowed = types.get(Path(name).suffix)
                    if response.status != 200 or (allowed and mime not in allowed):
                        return '{}: HTTP {}, {}'.format(name, response.status, mime)
                    if int(response.headers.get('Content-Length', -1)) != (self.root / name).stat().st_size:
                        return '{}: wrong content length'.format(name)
            except (OSError, urllib.error.URLError, ValueError) as error:
                return '{}: {}'.format(name, error)
            return None

        with ThreadPoolExecutor(max_workers=6) as pool:
            errors = [error for error in pool.map(head, sorted(self.files)) if error]
        self.record('HTTP files and MIME types', not errors,
                    '; '.join(errors) if errors else '{} files served correctly'.format(len(self.files)))
        audio = next((name for name in sorted(self.files) if name.endswith('.mp3')), None)
        if not audio:
            self.record('Audio byte ranges', False, 'no MP3 references found')
            return
        try:
            size = (self.root / audio).stat().st_size
            with request(audio, 'GET', {'Range': 'bytes=0-15'}) as response:
                ranged = response.status == 206 and response.headers.get('Content-Range') == 'bytes 0-15/{}'.format(size) and len(response.read(17)) == 16
            self.record('Audio byte ranges', ranged, '{}: first 16 bytes'.format(audio))
        except (OSError, urllib.error.URLError) as error:
            self.record('Audio byte ranges', False, str(error))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--project', type=Path, default=Path.cwd(), help='Dark Rooms checkout (default: current directory)')
    parser.add_argument('--url', help='optional loopback server root, e.g. http://localhost:8081')
    parser.add_argument('--json', action='store_true', help='emit a JSON report')
    args = parser.parse_args()
    checks = Checks(args.project.resolve())
    checks.references()
    checks.baseline()
    if args.url:
        checks.http(args.url)
    passed = bool(checks.rows) and all(row['passed'] for row in checks.rows)
    if args.json:
        print(json.dumps({'project': str(checks.root), 'passed': passed, 'checks': checks.rows,
                          'gameplay': 'not run by this script'}, indent=2))
    else:
        for row in checks.rows:
            print('[{}] {}: {}'.format('PASS' if row['passed'] else 'FAIL', row['check'], row['detail']))
        print('File/HTTP preflight {}. Browser gameplay is not tested by this script.'.format('passed' if passed else 'failed'))
    return 0 if passed else 1


if __name__ == '__main__':
    sys.exit(main())
