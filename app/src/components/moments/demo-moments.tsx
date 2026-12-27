// The prototype's sample Anlar (no server): the tab and the profiles share one copy, which never leaves this phone.
import { useState, useSyncExternalStore, type ReactNode } from 'react';

import { useMyFrame } from '@/components/rank/use-rank-look';
import { CommentsSheet } from '@/components/moments/comments-sheet';
import { MomentCard } from '@/components/moments/moment-card';
import { shareMoment, useMomentGift } from '@/components/moments/moment-gift';
import { useGreet } from '@/components/use-greet';
import { MOMENTS, userById, type Moment, type User } from '@/data/mock';
import { AUTHOR_SVIP, EXTRA_MOMENTS, MOMENT_TOPIC_OF, SEED_COMMENTS, agoLabel, type MomentComment } from '@/data/social-ui';
import { useApp } from '@/store';

export type DemoMoment = Moment & { topicId?: string };
type Demo = { moments: DemoMoment[]; liked: ReadonlySet<string>; comments: Record<string, MomentComment[]> };

let demo: Demo = { moments: [...EXTRA_MOMENTS, ...MOMENTS].map((m) => ({ ...m, topicId: MOMENT_TOPIC_OF[m.id] })), liked: new Set(), comments: SEED_COMMENTS };
const listeners = new Set<() => void>();
const change = (next: Partial<Demo>) => {
  demo = { ...demo, ...next };
  listeners.forEach((f) => f());
};
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
const read = () => demo;

export const useDemoMoments = () => useSyncExternalStore(subscribe, read, read).moments;

export const addDemoMoment = (m: Omit<DemoMoment, 'id' | 'userId' | 'likes' | 'comments' | 'time'>) =>
  change({ moments: [{ ...m, id: String(Date.now()), userId: 'me', likes: 0, comments: 0, time: 'şimdi' }, ...demo.moments] });

const toggleLike = (id: string) => {
  const liked = new Set(demo.liked);
  if (!liked.delete(id)) liked.add(id);
  change({ liked });
};

const addComment = (id: string, text: string) => {
  const c: MomentComment = { id: String(Date.now()), userId: 'me', text, time: 'şimdi' };
  change({ comments: { ...demo.comments, [id]: [...(demo.comments[id] ?? []), c] } });
};

/** The sample posts' cards and sheets; `profileOf` as in live-moments. */
export function useDemoMomentCards(profileOf?: string): { card: (m: DemoMoment) => ReactNode; sheets: ReactNode } {
  const { liked, comments } = useSyncExternalStore(subscribe, read, read);
  const myFrame = useMyFrame();
  const { blocked, me, settings, vipLevel } = useApp();
  const { hasGreeted, greet } = useGreet();
  const gift = useMomentGift();
  const [commentsFor, setCommentsFor] = useState<string | null>(null);
  const card = (item: DemoMoment) => {
    const isMe = item.userId === 'me';
    const author: User = isMe ? me : userById(item.userId);
    return (
      <MomentCard
        moment={item}
        author={author}
        isMe={isMe}
        svip={isMe ? vipLevel : (AUTHOR_SVIP[author.id] ?? 0)}
        vipLook={isMe ? settings : undefined}
        frameId={isMe ? myFrame : undefined}
        showDistance={settings.cityDiscovery}
        liked={liked.has(item.id)}
        likeCount={item.likes + (liked.has(item.id) ? 1 : 0)}
        timeLabel={agoLabel(item.time)}
        commentCount={item.comments + (comments[item.id]?.length ?? 0) - (SEED_COMMENTS[item.id]?.length ?? 0)}
        greeted={hasGreeted(author.id)}
        onLike={() => toggleLike(item.id)}
        onComment={() => setCommentsFor(item.id)}
        onShare={() => shareMoment(author.name, item.text)}
        onGreet={() => greet(author)}
        onGift={() => gift.open(author)}
        inProfile={!!profileOf}
      />
    );
  };
  const sheets = (
    <>
      {gift.sheet}
      <CommentsSheet
        visible={!!commentsFor}
        comments={(commentsFor ? (comments[commentsFor] ?? []) : []).filter((c) => !blocked.has(c.userId))}
        me={me}
        profileOf={profileOf}
        onClose={() => setCommentsFor(null)}
        onSend={(text) => {
          if (commentsFor) addComment(commentsFor, text);
        }}
      />
    </>
  );
  return { card, sheets };
}
