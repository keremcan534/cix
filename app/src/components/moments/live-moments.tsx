// What a live build does with a post, wherever its card shows (the Anlar tab, a profile's Anlar): like, comments,
// gift, share, delete and report. The rules (blocks, mutes, the contact filter) are the server's.
import { useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { type AlertButton } from 'react-native';

import { ActionSheet, type SheetOption } from '@/components/ActionSheet';
import { CommentsSheet } from '@/components/moments/comments-sheet';
import { MomentCard } from '@/components/moments/moment-card';
import { shareMoment, useMomentGift } from '@/components/moments/moment-gift';
import { useReport } from '@/components/report-sheet';
import { useGreet } from '@/components/use-greet';
import { userById } from '@/data/mock';
import type { MomentComment } from '@/data/social-ui';
import { showAlert } from '@/lib/alert';
import { newRef } from '@/lib/api';
import { eventShareText } from '@/lib/events';
import { shareLink } from '@/lib/links';
import { message, toLocal } from '@/lib/live';
import { cityDistanceText, shownDistance } from '@/lib/live/distances';
import { dropComment, dropMoment, onMomentChange, onNewMoment, sendComment, toggleLike, withChange, withNew } from '@/lib/live/moment-list';
import * as live from '@/lib/live/moments';
import { useApp } from '@/store';

const toSheet = (c: live.LiveComment): MomentComment => ({ id: c.id, userId: toLocal(c.author.id), text: c.text, time: live.agoText(c.createdAt), likes: c.likes, liked: c.liked });

/** Keeps a screen's list up with what I do to its posts on any screen (lib/live/moment-list). */
export function useMomentChanges(setList: Dispatch<SetStateAction<live.LiveMoment[] | null>>) {
  useEffect(() => onMomentChange((id, change) => setList((cur) => withChange(cur, id, change))), [setList]);
}

/** Puts an event I share from its page on top of a list that is mine to grow (`on`: the whole feed, my own profile). */
export function useMyNewMoments(setList: Dispatch<SetStateAction<live.LiveMoment[] | null>>, on: boolean) {
  useEffect(() => (on ? onNewMoment((m) => setList((cur) => withNew(cur, m))) : undefined), [setList, on]);
}

/**
 * The cards of `items` and the sheets they open. `profileOf`: on this person's profile (local id): the card doesn't
 * lead to the profile it is on, and greeting and gifts stay with the profile's own buttons.
 */
export function useLiveMomentCards(items: live.LiveMoment[] | null, profileOf?: string): { card: (m: live.LiveMoment) => ReactNode; sheets: ReactNode } {
  const { blocked, me, settings, toggleBlock } = useApp();
  const [menuFor, setMenuFor] = useState<live.LiveMoment | null>(null);
  const [commentsFor, setCommentsFor] = useState<string | null>(null);
  const [thread, setThread] = useState<live.LiveComment[] | null>(null);
  const { hasGreeted, greet } = useGreet();
  const report = useReport();
  const gift = useMomentGift();
  const openFor = useRef<string | null>(null);
  // A comment sent again after a failure keeps its request id, so the server stores it once.
  const commentRef = useRef<string | null>(null);

  const like = (m: live.LiveMoment) => {
    toggleLike(m).catch((e) => showAlert(m.liked ? 'Beğeni geri alınamadı' : 'Beğenilemedi', message(e)));
  };

  const removePost = (m: live.LiveMoment) =>
    showAlert('An silinsin mi?', 'Bu an ve yorumları herkesten kaldırılır.', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Sil', style: 'destructive', onPress: () => void dropMoment(m.id).catch((e) => showAlert('Silinemedi', message(e))) },
    ]);

  const block = (localId: string, name: string) =>
    showAlert(`${name} engellensin mi?`, 'Anlarını görmezsin, sana yazamaz.', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Engelle', style: 'destructive', onPress: () => toggleBlock(localId) },
    ]);

  const menuOptions = (m: live.LiveMoment): SheetOption[] => {
    const localId = toLocal(m.author.id);
    if (localId === 'me') return [{ label: 'Anı sil', destructive: true, icon: 'trash-outline', onPress: () => removePost(m) }];
    return [
      { label: 'Şikâyet et', icon: 'flag-outline', onPress: () => report.start({ type: 'moment', id: m.id, name: m.author.name, onBlock: () => toggleBlock(localId) }, () => {}) },
      { label: `${m.author.name} kişisini engelle`, destructive: true, icon: 'ban-outline', onPress: () => block(localId, m.author.name) },
    ];
  };

  const openComments = (m: live.LiveMoment) => {
    openFor.current = m.id;
    commentRef.current = null;
    setCommentsFor(m.id);
    setThread(null);
    live.comments(m.id).then(
      (list) => openFor.current === m.id && setThread(list),
      (e) => {
        if (openFor.current !== m.id) return;
        setThread([]);
        showAlert('Yorumlar açılamadı', message(e));
      },
    );
  };
  const closeComments = () => {
    openFor.current = null;
    setCommentsFor(null);
  };

  const send = async (text: string) => {
    const id = commentsFor;
    if (!id) return false;
    commentRef.current ??= newRef();
    try {
      const list = await sendComment(id, text, commentRef.current);
      commentRef.current = null;
      if (openFor.current === id) setThread(list);
      return true;
    } catch (e) {
      showAlert('Yorum gönderilemedi', message(e));
      return false;
    }
  };

  const openMoment = items?.find((m) => m.id === commentsFor);
  // My comments, and every comment under my post (the server also lets staff remove them).
  const canDelete = (c: MomentComment) => c.userId === 'me' || (!!openMoment && toLocal(openMoment.author.id) === 'me');
  const removeComment = (c: MomentComment) => {
    if (!commentsFor) return;
    dropComment(commentsFor, c.id).then(
      () => setThread((cur) => cur && cur.filter((x) => x.id !== c.id)),
      (e) => showAlert('Silinemedi', message(e)),
    );
  };
  const deleteComment = (c: MomentComment) =>
    showAlert('Yorum silinsin mi?', c.text.length > 80 ? `${c.text.slice(0, 80)}…` : c.text, [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Sil', style: 'destructive', onPress: () => removeComment(c) },
    ]);
  // A like shows at once and goes back if the server refuses it.
  const likeComment = (c: MomentComment) => {
    const on = !c.liked;
    const step = (x: live.LiveComment, up: boolean) => ({ ...x, liked: up, likes: Math.max(0, x.likes + (up ? 1 : -1)) });
    const patchComment = (f: (x: live.LiveComment) => live.LiveComment) => setThread((cur) => cur && cur.map((x) => (x.id === c.id ? f(x) : x)));
    patchComment((x) => step(x, on));
    live.likeComment(c.id, on).then(
      (r) => patchComment((x) => ({ ...x, liked: r.liked, likes: r.likes })),
      (e) => {
        patchComment((x) => (x.liked === on ? step(x, !on) : x));
        showAlert(on ? 'Beğenilemedi' : 'Beğeni geri alınamadı', message(e));
      },
    );
  };
  const reportComment = (c: MomentComment) => {
    const lc = thread?.find((x) => x.id === c.id);
    if (!lc || !commentsFor) return;
    // One sheet at a time: the comments close, the reasons open.
    closeComments();
    report.start({ type: 'comment', id: c.id, name: lc.author.name, note: c.text, onBlock: () => toggleBlock(c.userId) }, () => {});
  };
  const commentMenu = (c: MomentComment) => {
    if (!commentsFor || !thread?.some((x) => x.id === c.id)) return;
    const mine = c.userId === 'me';
    const buttons: AlertButton[] = [{ text: 'Vazgeç', style: 'cancel' }];
    if (canDelete(c)) buttons.push({ text: 'Sil', style: 'destructive', onPress: () => removeComment(c) });
    if (!mine) buttons.push({ text: 'Şikâyet et', onPress: () => reportComment(c) });
    showAlert('Yorum', c.text.length > 80 ? `${c.text.slice(0, 80)}…` : c.text, buttons);
  };

  const card = (item: live.LiveMoment) => {
    const localId = toLocal(item.author.id);
    const isMe = localId === 'me';
    const author = isMe ? me : userById(localId);
    const event = live.eventOf(item);
    return (
      <MomentCard
        moment={{ id: item.id, userId: localId, text: event ? (item.note ?? '') : item.text, image: item.imageUrl ?? undefined, likes: item.likes, comments: item.comments, time: '' }}
        event={event}
        author={author}
        isMe={isMe}
        svip={item.author.vipLevel}
        vipLook={isMe ? settings : item.author}
        frameId={item.author.frame ?? undefined}
        showDistance={settings.cityDiscovery}
        distanceText={cityDistanceText(shownDistance(item.author.distance, item.author.near))}
        liked={item.liked}
        likeCount={item.likes}
        timeLabel={live.agoText(item.createdAt)}
        commentCount={item.comments}
        greeted={hasGreeted(author.id)}
        onLike={() => like(item)}
        onComment={() => openComments(item)}
        onShare={() => (event ? shareLink(eventShareText(event)) : void shareMoment(author.name, item.text))}
        onGreet={() => greet(author)}
        onGift={() => gift.open(author)}
        onMore={() => setMenuFor(item)}
        inProfile={!!profileOf}
      />
    );
  };

  const sheets = (
    <>
      {gift.sheet}
      <CommentsSheet
        visible={!!commentsFor}
        loading={thread === null}
        comments={(thread ?? []).map(toSheet).filter((c) => !blocked.has(c.userId))}
        me={me}
        profileOf={profileOf}
        onClose={closeComments}
        onSend={send}
        onLongPress={commentMenu}
        onLike={likeComment}
        canDelete={canDelete}
        onDelete={deleteComment}
        onReport={reportComment}
      />
      <ActionSheet visible={!!menuFor} onClose={() => setMenuFor(null)} options={menuFor ? menuOptions(menuFor) : []} />
      {report.sheet}
    </>
  );
  return { card, sheets };
}
