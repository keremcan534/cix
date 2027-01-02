// A post's gift and share, the same from every screen that draws the card.
import { useState } from 'react';
import { Share } from 'react-native';

import { useGiftStage } from '@/components/fx/gift-stage';
import { ProfileGiftSheet } from '@/components/profile-gift-sheet';
import type { Gift, User } from '@/data/mock';
import { showAlert } from '@/lib/alert';
import { liveGift, liveMode, message } from '@/lib/live';
import { giftShelf, useLiveCatalog } from '@/lib/live/catalog-live';
import { markSendNote } from '@/lib/live/marks-live';
import { offeredInSmall } from '@/lib/privilege-gifts';
import { router } from '@/lib/router';
import { useApp } from '@/store';

/**
 * A gift to a post's writer, from the post (no confirmation, as every gift). Live mode: the server takes the coins at
 * its price and pays the writer (POST /api/gifts/send, no room); the prototype spends on this phone. Its animation
 * plays over the screen once it went (components/fx/gift-stage; `sheet` draws it too).
 */
export function useMomentGift() {
  const { coins, svipLevel, nobleTier, vipDays, spendCoins, spendBlock, recordGift, bump, me } = useApp();
  const stage = useGiftStage();
  const gifts = offeredInSmall(giftShelf(useLiveCatalog()), { svipLevel, nobleTier, sub: vipDays > 0 });
  const [to, setTo] = useState<User | null>(null);
  const toWallet = { text: 'Jeton yükle', onPress: () => router.push('/cuzdan') };
  const send = async (g: Gift): Promise<boolean> => {
    if (!to) return false;
    if ((g.minSvip ?? 0) > svipLevel) {
      showAlert('Üyelere özel hediye', `${g.name}, VIP ${g.minSvip} ve üstü için. Senin seviyen: VIP ${svipLevel}.`);
      return false;
    }
    if (liveMode()) {
      const limited = spendBlock(g.price);
      if (limited && limited !== 'Yetersiz bakiye.') {
        showAlert('Hediye gönderilemedi', limited);
        return false;
      }
      try {
        await liveGift(to.id, g.id, 1, undefined, 'moment', g.price);
      } catch (e) {
        showAlert('Hediye gönderilemedi', message(e), [{ text: 'Tamam', style: 'cancel' }, toWallet]);
        return false;
      }
    } else if (!spendCoins(g.price, `Hediye: ${g.name} → ${to.name}`)) {
      showAlert('Yetersiz jeton', 'Hediye göndermek için jeton yükle.', [{ text: 'Vazgeç', style: 'cancel' }, toWallet]);
      return false;
    }
    recordGift(to.id, g.id, 1);
    bump('giftsSent', 1);
    stage.play(g, me.name, to.name, 1);
    return true;
  };
  const sheet = (
    <>
      {to ? <ProfileGiftSheet visible name={to.name} gifts={gifts} coins={coins} svipLevel={svipLevel} onClose={() => setTo(null)} onSend={send} noteOf={(g) => markSendNote(g, to.id, to.name)} /> : null}
      {stage.node}
    </>
  );
  return { open: setTo, sheet };
}

export async function shareMoment(name: string, text: string) {
  try {
    await Share.share({ message: `${name} bir an paylaştı: “${text}” · Similar Club` });
  } catch {
    showAlert('Paylaşılamadı', 'Bu cihazda paylaşım desteklenmiyor.');
  }
}
