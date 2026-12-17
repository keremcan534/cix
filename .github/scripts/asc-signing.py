#!/usr/bin/env python3
"""Signing for the TestFlight build (.github/workflows/testflight.yml), through the App Store Connect API.

  setup   <work dir> <bundle id>...  an Apple Distribution certificate made for this run (its private key never
                                     leaves the machine), and an App Store profile for each bundle id (registered
                                     first if Apple doesn't know it); writes cert.p12 and the profiles, state.json
  cleanup <work dir>                 deletes this run's profiles and revokes its certificate (builds already uploaded
                                     stay valid: an App Store certificate's revocation doesn't touch them)

The key comes from ASC_KEY_ID, ASC_ISSUER_ID and the file ASC_KEY_PATH (secrets entered by the owners). Nothing is
kept between runs, so the team never runs out of certificates and no certificate is stored anywhere.
"""
import base64
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request

import jwt  # PyJWT (with cryptography for ES256), installed by the workflow

API = 'https://api.appstoreconnect.apple.com/v1'


def token():
    with open(os.environ['ASC_KEY_PATH']) as f:
        key = f.read()
    now = int(time.time())
    return jwt.encode(
        {'iss': os.environ['ASC_ISSUER_ID'], 'iat': now, 'exp': now + 15 * 60, 'aud': 'appstoreconnect-v1'},
        key, algorithm='ES256', headers={'kid': os.environ['ASC_KEY_ID'], 'typ': 'JWT'})


def call(method, path, body=None):
    req = urllib.request.Request(API + path, method=method, data=json.dumps(body).encode() if body else None)
    req.add_header('Authorization', 'Bearer ' + token())
    req.add_header('Content-Type', 'application/json')
    try:
        with urllib.request.urlopen(req) as r:
            raw = r.read()
            return json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:
        detail = e.read().decode(errors='replace')
        raise SystemExit(f'App Store Connect {method} {path.split("?")[0]}: {e.code} {detail[:800]}')


def run(*cmd):
    subprocess.run(cmd, check=True)


def setup(work, bundle_ids):
    os.makedirs(work, exist_ok=True)
    state = {'certificate': None, 'profiles': []}
    state_path = os.path.join(work, 'state.json')
    key = os.path.join(work, 'dist.key')
    csr = os.path.join(work, 'dist.csr')
    run('openssl', 'req', '-new', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', csr,
        '-subj', '/CN=Similar Club CI/O=SIMILARCLUB LTD/C=GB')
    with open(csr) as f:
        csr_text = f.read()
    cert = call('POST', '/certificates', {'data': {'type': 'certificates', 'attributes': {
        'certificateType': 'DISTRIBUTION', 'csrContent': csr_text}}})['data']
    state['certificate'] = cert['id']
    with open(state_path, 'w') as f:
        json.dump(state, f)
    der = os.path.join(work, 'dist.cer')
    with open(der, 'wb') as f:
        f.write(base64.b64decode(cert['attributes']['certificateContent']))
    pem = os.path.join(work, 'dist.pem')
    run('openssl', 'x509', '-inform', 'DER', '-in', der, '-out', pem)
    # -legacy: macOS's `security import` reads only the older PKCS#12 encryption.
    p12 = ['openssl', 'pkcs12', '-export', '-inkey', key, '-in', pem, '-out', os.path.join(work, 'cert.p12'),
           '-passout', 'pass:' + os.environ['P12_PASSWORD']]
    try:
        run(*p12[:3], '-legacy', *p12[3:])
    except subprocess.CalledProcessError:
        run(*p12)  # LibreSSL (macOS's own openssl) has no -legacy and writes the old format anyway

    stamp = os.environ.get('GITHUB_RUN_ID', str(int(time.time())))
    profiles = {}
    for bid in bundle_ids:
        found = call('GET', '/bundleIds?filter[identifier]=' + bid + '&limit=50')['data']
        match = [b for b in found if b['attributes']['identifier'] == bid]
        if match:
            bundle = match[0]['id']
        else:
            bundle = call('POST', '/bundleIds', {'data': {'type': 'bundleIds', 'attributes': {
                'identifier': bid, 'name': 'Similar Club ' + bid.split('.')[-1], 'platform': 'IOS'}}})['data']['id']
            print('registered bundle id', bid)
        name = f'CI {bid} {stamp}'
        prof = call('POST', '/profiles', {'data': {'type': 'profiles', 'attributes': {
            'name': name, 'profileType': 'IOS_APP_STORE'}, 'relationships': {
            'bundleId': {'data': {'type': 'bundleIds', 'id': bundle}},
            'certificates': {'data': [{'type': 'certificates', 'id': cert['id']}]}}}})['data']
        state['profiles'].append(prof['id'])
        with open(state_path, 'w') as f:
            json.dump(state, f)
        content = base64.b64decode(prof['attributes']['profileContent'])
        uuid = prof['attributes']['uuid']
        for d in ('~/Library/MobileDevice/Provisioning Profiles', '~/Library/Developer/Xcode/UserData/Provisioning Profiles'):
            d = os.path.expanduser(d)
            os.makedirs(d, exist_ok=True)
            with open(os.path.join(d, uuid + '.mobileprovision'), 'wb') as f:
                f.write(content)
        profiles[bid] = name
        print('profile', name)
    with open(os.path.join(work, 'profiles.json'), 'w') as f:
        json.dump(profiles, f)
    os.remove(key)


def cleanup(work):
    path = os.path.join(work, 'state.json')
    if not os.path.exists(path):
        return
    with open(path) as f:
        state = json.load(f)
    for pid in state['profiles']:
        try:
            call('DELETE', '/profiles/' + pid)
        except SystemExit as e:
            print(e)
    if state['certificate']:
        try:
            call('DELETE', '/certificates/' + state['certificate'])
            print('certificate revoked')
        except SystemExit as e:
            print(e)


if __name__ == '__main__':
    if sys.argv[1] == 'setup':
        setup(sys.argv[2], sys.argv[3:])
    else:
        cleanup(sys.argv[2])
