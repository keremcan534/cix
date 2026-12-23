/// <reference types="node" />
// Profile affiliations and what the "Ben" tab shows about me. Demo: the agency a user shows on their profile, and
// that the demo account has a gender to show. Live mode (lib/me-view): my agency from GET /api/agency/me, the Ben
// menu rows that depend on it, my profile from GET /api/me with nothing of the demo left, and no local staff roles.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { AGENCIES, agencyOf } from '@/data/agency';
import { ME, USERS } from '@/data/mock';
import { NO_EXTRAS } from '@/data/profile';
import { INITIAL_RBAC, initialUserRoles, shownStaffBadge } from '@/data/rbac';
import { agencyLinkOf, agencyScreensHidden, myCompletion, theirAgencyRole, profileFromServer, rowVisible, streamerCenterVisible, type ServerMeView } from '@/lib/me-view';
import type { Me, MyAgency } from '@/lib/agency-net';

describe('Profil: ajans ve cinsiyet', () => {
  test('ajans sahipleri kendi ajanslarında "owner" olarak görünür', () => {
    for (const a of AGENCIES.filter((x) => x.status === 'active')) {
      const owner = USERS.find((u) => u.name === a.owner)!;
      assert.deepEqual(agencyOf(owner.id), { agency: a, role: 'owner' });
    }
  });

  test('ajansı olmayan kullanıcıda ajans yok', () => {
    assert.equal(agencyOf('u3'), null);
    assert.equal(agencyOf('yok'), null);
  });

  test('kapalı ajans profilde gösterilmez', () => {
    const closed = AGENCIES.find((a) => a.status === 'closed')!;
    const owner = USERS.find((u) => u.name === closed.owner)!;
    assert.equal(agencyOf(owner.id), null);
  });

  test('demo hesabının cinsiyeti tanımlı (rozet yalnızca yaş göstermez)', () => {
    assert.ok(ME.gender);
    assert.notEqual(ME.showGender, false);
  });
});

const agency = (id: string, viewer: MyAgency['viewer'], status: MyAgency['status']) => ({ id, name: `Ajans ${id}`, viewer, status }) as unknown as MyAgency;
const me = (p: Partial<Me>): Me => ({ membership: null, requests: [], transfer: null, agencies: [], platform: [], ...p });
const membership = { agency: { id: 'm1', name: 'Yayın Ajansı', code: 'YA1', level: 1, parentName: null }, joinedAt: '2026-10-01', method: 'code' };

describe('Canlı: başkasının profilindeki ajans (GET /api/user agency.role)', () => {
  test('ajans sahibi "Ajans sahibi", yayıncı ve eski sunucu "Yayıncı"', () => {
    assert.equal(theirAgencyRole('owner'), 'Ajans sahibi');
    assert.equal(theirAgencyRole('streamer'), 'Yayıncı');
    assert.equal(theirAgencyRole(undefined), 'Yayıncı');
  });
});

describe('Canlı: ajansım sunucudan (GET /api/agency/me)', () => {
  test('onaylı ya da askıdaki sahibi olduğum ajans "owner"', () => {
    assert.deepEqual(agencyLinkOf(me({ agencies: [agency('a1', 'owner', 'approved')] })), { id: 'a1', name: 'Ajans a1', role: 'owner' });
    assert.deepEqual(agencyLinkOf(me({ agencies: [agency('a2', 'owner', 'suspended')] })), { id: 'a2', name: 'Ajans a2', role: 'owner' });
  });

  test('taslak ya da bekleyen başvuru henüz ajans değil', () => {
    assert.equal(agencyLinkOf(me({ agencies: [agency('a1', 'owner', 'draft'), agency('a2', 'owner', 'pending')] })), null);
  });

  test('ekibinde olduğum ajans "staff"; sahibi olduğum önce gelir', () => {
    assert.deepEqual(agencyLinkOf(me({ agencies: [agency('s1', 'staff', 'approved')] })), { id: 's1', name: 'Ajans s1', role: 'staff' });
    assert.equal(agencyLinkOf(me({ agencies: [agency('s1', 'staff', 'approved'), agency('o1', 'owner', 'approved')] }))?.id, 'o1');
  });

  test('yayın yaptığım ajans "member"; üst ajans ya da merkez bakışı ajans sayılmaz', () => {
    assert.deepEqual(agencyLinkOf(me({ membership })), { id: 'm1', name: 'Yayın Ajansı', role: 'member' });
    assert.equal(agencyLinkOf(me({ agencies: [agency('p1', 'parent', 'approved'), agency('c1', 'center', 'approved')] })), null);
  });

  test('cevap yoksa ya da hiçbir ajansım yoksa ajans yok', () => {
    assert.equal(agencyLinkOf(null), null);
    assert.equal(agencyLinkOf(me({})), null);
  });
});

describe('Ben menüsü: hangi satır görünür', () => {
  const live = { demo: false, live: true };
  test('ajans satırı sunucunun cevabına göre; cevap gelmeden gizli', () => {
    assert.equal(rowVisible({ agencyOnly: true }, { ...live, hasAgency: true }), true);
    assert.equal(rowVisible({ agencyOnly: true }, { ...live, hasAgency: false }), false);
    assert.equal(rowVisible({ agencyOnly: true }, { ...live, hasAgency: null }), false);
  });

  test('sunucuda karşılığı olmayan satırlar canlıda gizli, demoda görünür', () => {
    assert.equal(rowVisible({ localOnly: true, agencyOnly: true }, { ...live, hasAgency: true }), false);
    assert.equal(rowVisible({ localOnly: true, agencyOnly: true }, { demo: true, live: false, hasAgency: true }), true);
  });

  test('Yayıncı Merkezi yalnız yayıncı kadında; erkekte ve yayıncı olmayan kadında hiç (sahipler, 25 Kasım 2026)', () => {
    assert.equal(streamerCenterVisible('Kadın', true), true);
    assert.equal(streamerCenterVisible('Kadın', false), false);
    assert.equal(streamerCenterVisible('Kadın', null), false, 'sunucunun cevabı gelmeden görünmez');
    assert.equal(streamerCenterVisible('Erkek', true), false);
    assert.equal(streamerCenterVisible(undefined, true), false);
  });

  test('ajansa katılan kadın ajans ekranlarını hiç görmez; sahibi ve ekibi görür', () => {
    assert.equal(agencyScreensHidden('Kadın', 'member'), true);
    assert.equal(agencyScreensHidden('Kadın', 'owner'), false);
    assert.equal(agencyScreensHidden('Kadın', 'staff'), false);
    assert.equal(agencyScreensHidden('Erkek', 'member'), false);
    assert.equal(agencyScreensHidden('Kadın', null), false);
    assert.equal(rowVisible({ agencyOnly: true }, { ...live, hasAgency: true, agencyHidden: true }), false);
  });

  test('yönetim ekranları yalnızca demo derlemesinde', () => {
    assert.equal(rowVisible({ demoOnly: true }, { ...live, hasAgency: false }), false);
    assert.equal(rowVisible({ demoOnly: true }, { demo: true, live: true, hasAgency: false }), true);
    assert.equal(rowVisible({}, { ...live, hasAgency: null }), true);
  });
});

const serverMe = (p: Partial<ServerMeView> = {}): ServerMeView => ({
  id: '7f1c2a9e-0000-4000-8000-000000000001',
  name: 'Ayşe',
  coins: 0,
  diamonds: 0,
  createdAt: '2026-10-20T09:30:00.000Z',
  username: null,
  gender: null,
  age: null,
  city: null,
  bio: '',
  interests: [],
  avatarUrl: null,
  ...p,
});

describe('Canlı: profilim sunucudan (GET /api/me)', () => {
  test('boş alanlar boş kalır; demo kullanıcı adı, doğum tarihi ve mavi tik gelmez', () => {
    const p = profileFromServer(serverMe());
    assert.equal(p.username, '');
    assert.notEqual(p.username, 'sen');
    assert.equal(p.birthDate, '');
    assert.equal(p.verified, false);
    assert.equal(p.age, 0);
    assert.equal(p.city, '');
    assert.equal(p.avatar, '');
    assert.equal(p.gender, undefined);
  });

  test('katılma tarihi hesabın açıldığı gün', () => {
    assert.equal(profileFromServer(serverMe()).joinedAt, '2026-10-20');
  });

  test('girişin cevabındaki kendi numaram hemen gelir; numara yoksa öncekinin numarası kalmaz', () => {
    assert.equal(profileFromServer(serverMe({ publicNo: '10100042' })).publicNo, '10100042');
    const none = profileFromServer(serverMe({ publicNo: null }));
    assert.ok('publicNo' in none && none.publicNo === undefined, 'başka hesabın numarası üstüne yazılır');
    assert.equal(profileFromServer(serverMe({ publicNo: '100000007919' })).publicNo, undefined, 'eski 12 haneli biçim');
  });

  test('sunucunun gönderdiği alanlar olduğu gibi gelir', () => {
    const p = profileFromServer(serverMe({ username: 'ayse.k', gender: 'Kadın', age: 24, city: 'İzmir', birthDate: '2002-03-14T00:00:00.000Z', verified: true }));
    assert.equal(p.username, 'ayse.k');
    assert.equal(p.gender, 'Kadın');
    assert.equal(p.age, 24);
    assert.equal(p.city, 'İzmir');
    assert.equal(p.birthDate, '2002-03-14');
    assert.equal(p.verified, true);
  });

  test('profil tamamlama doldurulan alanlara göre, demonun ek alanları sayılmaz', () => {
    const empty = { ...ME, ...profileFromServer(serverMe({ name: 'Sen' })) };
    const filled = { ...ME, ...profileFromServer(serverMe({ bio: 'Merhaba', city: 'İzmir', gender: 'Kadın', interests: ['🎧 Müzik'], avatarUrl: 'https://x/y.jpg' })) };
    // The server's own answer with nothing beyond the basics: read, and empty.
    const nothing = { extras: NO_EXTRAS, album: 0, photoPost: false, voice: false, genderVerified: false };
    assert.equal(myCompletion(empty, true, nothing), 0);
    assert.equal(myCompletion(filled, true, nothing), 46, 'temel bilgiler: 13 maddenin 6’sı');
    // The demo profile counts its sample extras (job, tags, languages): live mode does not.
    assert.ok(myCompletion(filled, false, null)! > 46);
  });

  test('profil tamamlama: hepsi okunmadan sayı yok; albüm boşken Anlar’daki fotoğraf da beklenir', () => {
    const filled = { ...ME, verified: false };
    assert.equal(myCompletion(filled, true, null), null);
    assert.equal(myCompletion(filled, true, { photoPost: true }), null, 'ek bilgiler okunmadı');
    assert.equal(myCompletion(filled, true, { extras: NO_EXTRAS, album: 0 }), null, 'paylaşımlar okunmadı');
    assert.equal(typeof myCompletion(filled, true, { extras: NO_EXTRAS, album: 1 }), 'number', 'albümde fotoğraf varsa paylaşımlar beklenmez');
  });
});

describe('Personel rozeti', () => {
  test('canlıda yerel roller boş başlar; demoda örnek roller var', () => {
    assert.deepEqual(initialUserRoles({ live: true, demo: true }), []);
    assert.deepEqual(initialUserRoles({ live: true, demo: false }), []);
    assert.ok(initialUserRoles({ live: false, demo: true }).some((u) => u.userId === 'me'));
  });

  test('canlıda rozet sunucudaki rollerden: benimki hesabımdan, başkasınınki profilinden', () => {
    const demoRoles = { ...INITIAL_RBAC, userRoles: initialUserRoles({ live: false, demo: true }) };
    assert.equal(shownStaffBadge(demoRoles, 'me', true, null), null);
    assert.equal(shownStaffBadge(demoRoles, 'me', true, 'admin'), 'Yönetici');
    assert.equal(shownStaffBadge(demoRoles, 'me', true, 'moderator'), 'Moderatör');
    // My role never becomes someone else's; theirs comes with their profile (undefined until read).
    assert.equal(shownStaffBadge(demoRoles, 'u3', true, 'admin'), null);
    assert.equal(shownStaffBadge(demoRoles, 'u3', true, null, 'moderator'), 'Moderatör');
    assert.equal(shownStaffBadge(demoRoles, 'u3', true, null, 'admin'), 'Yönetici');
    assert.equal(shownStaffBadge(demoRoles, 'u3', true, 'admin', null), null);
    assert.equal(shownStaffBadge(demoRoles, 'me', true, null, 'admin'), null, 'benim rozetim yalnızca kendi rolümden');
  });

  test('demoda rozet yerel rollerden', () => {
    const demoRoles = { ...INITIAL_RBAC, userRoles: initialUserRoles({ live: false, demo: true }) };
    assert.equal(shownStaffBadge(demoRoles, 'me', false, null), 'Yönetici');
  });
});
