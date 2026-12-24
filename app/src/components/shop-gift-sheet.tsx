// Mağaza hediyesi (server/api/economy.mjs POST /api/shop/gift, lib/shop-gift-core): the sheet a shop card's small 🎁
// opens, in the shape of Çarşı's preview sheet (components/frame-preview). Who gets it (Son sohbetler, newest chat first;
// Odadakiler while I'm in a room; ID ile: their app ID, shown before it is picked), how long (the item's durations),
// an optional short note, and one button with the total. A confirmation says it all once more before anything is paid.
// The recipient earns nothing from it: the item goes into their Çantam to wear.
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from '@/lib/router';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { KeyboardAvoid } from '@/components/keyboard-avoid';
import { Text, TextInput } from '@/components/text';
import { GlossButton } from '@/components/fx/float';
import { PressableScale } from '@/components/fx/surface';
import { Photo } from '@/components/photo';
import { Icon3D } from '@/components/Icon3D';
import type { Cosmetic } from '@/data/catalog';
import { userById } from '@/data/mock';
import { showAlert } from '@/lib/alert';
import { liveMode, liveShopGift, rememberUser, toServer } from '@/lib/live';
import { lookup } from '@/lib/api';
import { MotionCover } from '@/lib/motion-scope';
import { roomPeopleNow } from '@/lib/room-people-now';
import { GIFT_NOTE_MAX, giftBlock, giftIdOf, giftWhat, noteOf, recentPeople, roomPeople, type GiftPerson } from '@/lib/shop-gift-core';
import { useApp } from '@/store';
import { fonts, makeStyles, SCRIM, useTheme } from '@/theme';

type Tab = 'recent' | 'room' | 'id';

/** A person the store can name (a live account or the demo's), or null. */
const personOf = (id: string): GiftPerson | null => {
  const u = userById(id);
  return u && u.name ? { id, name: u.name, avatar: u.avatar } : null;
};

/** `to`: someone already picked (a profile's or a room card's "Mağazadan hediye et"). */
export function ShopGiftSheet({ item, to, onClose }: { item: Cosmetic | null; to?: GiftPerson | null; onClose: () => void }) {
  const { conversations, blocked, coins, vipLevel } = useApp();
  const { colors, semantic } = useTheme();
  const styles = useStyles();
  const { height } = useWindowDimensions();
  const { top, bottom } = useSafeAreaInsets();
  const room = roomPeopleNow();
  const [tab, setTab] = useState<Tab>('recent');
  const [picked, setPicked] = useState<GiftPerson | null>(to ?? null);
  const [days, setDays] = useState<number | null | undefined>(undefined);
  const [note, setNote] = useState('');
  const [typed, setTyped] = useState('');
  const [found, setFound] = useState<GiftPerson | null>(null);
  const [finding, setFinding] = useState(false);
  const [findError, setFindError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!item) return null;

  const durations = item.days && item.plans?.length ? [{ days: item.days, price: item.price }, ...item.plans].sort((a, b) => a.days - b.days) : [{ days: item.days, price: item.price }];
  const chosen = durations.find((o) => o.days === (days === undefined ? item.days : days)) ?? durations[0];
  const base = { me: 'me', blocked, person: personOf };
  const recent = recentPeople(conversations, base);
  const here = roomPeople(room, base);
  const list = tab === 'recent' ? recent : tab === 'room' ? here : found ? [found] : [];
  // Someone picked before (a shortcut) stays on top of every list.
  const shown = picked && !list.some((p) => p.id === picked.id) ? [picked, ...list] : list;
  const block = giftBlock(item, vipLevel);
  const short = coins < chosen.price;

  const find = async () => {
    const no = giftIdOf(typed);
    if (!no) return setFindError('ID 8 ya da 12 haneli olmalı');
    setFindError(null);
    if (!liveMode()) return setFindError('ID ile arama için internete bağlı olmalısın');
    setFinding(true);
    try {
      const r = await lookup(no);
      if (!r) return setFindError('Bu ID ile kimse bulunamadı');
      rememberUser({ id: r.user.id, name: r.user.name, avatarUrl: r.user.avatarUrl, publicNo: r.user.publicNo });
      const p = { id: r.user.id, name: r.user.name, avatar: r.user.avatarUrl ?? undefined };
      setFound(p);
      setPicked(p);
    } catch (e) {
      setFindError(e instanceof Error && e.message ? e.message : 'Aranamadı, tekrar dene');
    } finally {
      setFinding(false);
    }
  };

  const send = () => {
    if (!picked) return showAlert('Kime hediye edeceksin?', 'Önce listeden birini seç ya da ID ile bul.');
    if (block) return showAlert('VIP gerekli', block, [{ text: 'Vazgeç', style: 'cancel' }, { text: 'VIP’e bak', onPress: () => (onClose(), router.push('/vip')) }]);
    if (short) return showAlert('Yetersiz jeton', `Bu hediye ${chosen.price.toLocaleString('tr-TR')} jeton.`, [{ text: 'Vazgeç', style: 'cancel' }, { text: 'Jeton yükle', onPress: () => (onClose(), router.push('/cuzdan')) }]);
    const what = giftWhat(item.name, chosen.days);
    const text = noteOf(note);
    showAlert(`🎁 ${picked.name}`, `${what} hediye edilsin mi?\nToplam: ${chosen.price.toLocaleString('tr-TR')} jeton${text ? `\nNot: “${text}”` : ''}\n\nEşya ${picked.name} kişisinin Çantam bölümüne gider.`, [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'Hediye et',
        onPress: async () => {
          const server = toServer(picked.id);
          if (!server) return showAlert('Gönderilemedi', 'Bu kişiye hediye yalnızca uygulamanın canlı sürümünde gider.');
          setBusy(true);
          const err = await liveShopGift(item.id, server, chosen.price, chosen.days ?? 0, text);
          setBusy(false);
          if (err) return showAlert('Hediye gönderilemedi', err);
          onClose();
          showAlert('Hediye gönderildi 🎁', `${picked.name} kişisine ${what} gönderdin. Eşya onun Çantam bölümünde.`);
        },
      },
    ]);
  };

  const meta = [chosen.days ? `${chosen.days} gün` : 'Kalıcı', item.minVip ? `VIP ${item.minVip}+` : null].filter(Boolean).join(' · ');
  const TABS: { key: Tab; label: string }[] = [
    { key: 'recent', label: 'Son sohbetler' },
    ...(here.length ? [{ key: 'room' as const, label: 'Odadakiler' }] : []),
    { key: 'id', label: 'ID ile' },
  ];

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <MotionCover>
        {/* The window doesn't shrink for the keyboard: without this it covers the boxes and the button. */}
        <KeyboardAvoid style={styles.wrap}>
          <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Kapat" />
          <View style={[styles.sheet, { marginTop: top, maxHeight: Math.round(height * 0.9), paddingBottom: Math.max(16, bottom + 8) }]}>
            <View style={styles.head}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.title} numberOfLines={1}>
                  {item.name} · hediye et
                </Text>
                <Text style={styles.meta}>{meta} · çantasına gider</Text>
              </View>
              <Pressable onPress={onClose} hitSlop={8} style={styles.close} accessibilityRole="button" accessibilityLabel="Kapat">
                <Ionicons name="close" size={20} color={colors.textDim} />
              </Pressable>
            </View>

            <View style={styles.tabs} accessibilityRole="tablist">
              {TABS.map((t) => (
                <Pressable key={t.key} onPress={() => setTab(t.key)} hitSlop={4} style={[styles.chip, tab === t.key && styles.chipOn]} accessibilityRole="tab" accessibilityState={{ selected: tab === t.key }}>
                  <Text style={[styles.chipText, tab === t.key && styles.chipTextOn]}>{t.label}</Text>
                </Pressable>
              ))}
            </View>

            <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {tab === 'id' && (
                <View style={styles.idRow}>
                  <TextInput
                    value={typed}
                    onChangeText={(v) => {
                      setTyped(v);
                      setFindError(null);
                    }}
                    onSubmitEditing={() => void find()}
                    placeholder="8 ya da 12 haneli ID"
                    placeholderTextColor={colors.textDim}
                    keyboardType="number-pad"
                    maxLength={16}
                    style={styles.input}
                    accessibilityLabel="Kişinin uygulama ID'si"
                  />
                  <PressableScale hitSlop={6} onPress={() => void find()}>
                    <GlossButton label={finding ? 'Aranıyor' : 'Bul'} tone="action" small />
                  </PressableScale>
                </View>
              )}
              {tab === 'id' && !!findError && <Text style={styles.error}>{findError}</Text>}
              {shown.length === 0 ? (
                <Text style={styles.empty}>{tab === 'recent' ? 'Henüz kimseyle sohbet etmedin. ID ile bulabilirsin.' : tab === 'room' ? 'Odada şu an kimse yok.' : 'Kişinin ID’sini yazıp Bul’a dokun.'}</Text>
              ) : (
                shown.map((p) => {
                  const on = picked?.id === p.id;
                  return (
                    <Pressable key={p.id} onPress={() => setPicked(p)} style={[styles.person, on && styles.personOn]} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={p.name}>
                      <Photo uri={p.avatar} kind="face" style={styles.face} />
                      <Text style={styles.personName} numberOfLines={1}>
                        {p.name}
                      </Text>
                      {on && <Ionicons name="checkmark-circle" size={20} color={semantic.action} />}
                    </Pressable>
                  );
                })
              )}

              {durations.length > 1 && (
                <>
                  <Text style={styles.label}>Süre</Text>
                  <View style={styles.durations} accessibilityRole="radiogroup" accessibilityLabel="Süre">
                    {durations.map((o) => {
                      const on = o.days === chosen.days;
                      return (
                        <Pressable key={String(o.days)} onPress={() => setDays(o.days)} hitSlop={4} style={[styles.duration, on && styles.durationOn]} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={`${o.days} gün, ${o.price.toLocaleString('tr-TR')} jeton`}>
                          <Text style={[styles.durationText, on && styles.durationTextOn]}>{o.days}g</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </>
              )}
            </ScrollView>

            {/* Below the list, not at its end: with 30 chats the keyboard shrinks the list and the note was out of sight. */}
            <TextInput
              value={note}
              onChangeText={(v) => setNote(v.slice(0, GIFT_NOTE_MAX))}
              placeholder="Kısa not (isteğe bağlı)"
              placeholderTextColor={colors.textDim}
              maxLength={GIFT_NOTE_MAX}
              style={[styles.input, styles.note]}
              accessibilityLabel="Hediyeye kısa not"
            />

            <View style={styles.footer}>
              {block ? <Text style={styles.warn}>{block}</Text> : null}
              <PressableScale hitSlop={7} onPress={busy ? undefined : send}>
                <GlossButton
                  label={busy ? 'Gönderiliyor' : `Hediye et · ${chosen.price.toLocaleString('tr-TR')}`}
                  tone={block || !picked ? 'locked' : 'money'}
                  icon={block ? <Ionicons name="lock-closed" size={14} color={colors.textDim} /> : <Icon3D name="coin" size={18} />}
                />
              </PressableScale>
              <Text style={styles.fine}>Alıcıya elmas ya da kazanç yazılmaz; eşya yalnız kullanılır.</Text>
            </View>
          </View>
        </KeyboardAvoid>
      </MotionCover>
    </Modal>
  );
}

const useStyles = makeStyles(({ colors, edge, semantic }) => ({
  wrap: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: SCRIM },
  sheet: { flexShrink: 1, backgroundColor: colors.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 12, ...edge.sheet },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingBottom: 6 },
  title: { color: colors.text, fontFamily: fonts.display, fontSize: 18, lineHeight: 24 },
  meta: { color: colors.textDim, fontSize: 12 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 16, paddingBottom: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: colors.border },
  chipOn: { backgroundColor: semantic.action, borderColor: semantic.action },
  chipText: { color: colors.textDim, fontSize: 13, fontWeight: '700' },
  chipTextOn: { color: semantic.actionInk },
  body: { paddingHorizontal: 16, paddingBottom: 8, gap: 6 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, paddingHorizontal: 8, borderRadius: 14 },
  personOn: { backgroundColor: colors.cardAlt },
  face: { width: 36, height: 36, borderRadius: 18 },
  personName: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '600' },
  empty: { color: colors.textDim, fontSize: 13, textAlign: 'center', paddingVertical: 12 },
  idRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: { flex: 1, minWidth: 0, color: colors.text, fontSize: 15, borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9, outlineStyle: 'none' } as object,
  note: { flex: 0, marginTop: 4, marginHorizontal: 16, marginBottom: 8 },
  error: { color: colors.red, fontSize: 12 },
  label: { color: colors.textDim, fontSize: 13, fontWeight: '700', marginTop: 6 },
  durations: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  duration: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999, borderWidth: 1, borderColor: colors.border },
  durationOn: { backgroundColor: colors.primaryText, borderColor: colors.primaryText },
  durationText: { color: colors.textDim, fontSize: 13, fontWeight: '700' },
  durationTextOn: { color: '#fff' },
  footer: { paddingHorizontal: 16, paddingTop: 10, alignItems: 'center', gap: 6 },
  warn: { color: colors.gold, fontSize: 12, textAlign: 'center' },
  fine: { color: colors.textDim, fontSize: 11, textAlign: 'center' },
}));
