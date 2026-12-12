// The web build: an API game in an iframe. TingU's page talks to the app over postMessage there; this build only shows
// the game (the phone apps are where it is played), so its calls are left unanswered except closing.
import { forwardRef, useEffect, useImperativeHandle } from 'react';
import { View } from 'react-native';

import { gameCallOf } from '@/lib/api-games-core';

export type ApiGameViewHandle = { rechargeEnd: () => void };
type Props = { url: string; onFail: (why: string) => void; onExit: () => void; onRecharge: () => void };

export const ApiGameView = forwardRef<ApiGameViewHandle, Props>(function ApiGameView({ url, onExit, onRecharge }, ref) {
  useImperativeHandle(ref, () => ({ rechargeEnd: () => {} }));
  useEffect(() => {
    const on = (e: MessageEvent) => {
      const m = gameCallOf(typeof e.data === 'string' ? e.data : JSON.stringify(e.data ?? null));
      if (m?.call === 'closeGame') onExit();
      if (m?.call === 'showRecharge') onRecharge();
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, [onExit, onRecharge]);
  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <iframe src={url} title="Oyun" style={{ border: 0, width: '100%', height: '100%' }} sandbox="allow-scripts allow-same-origin" />
    </View>
  );
});
