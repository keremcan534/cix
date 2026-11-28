// Web preview: an API game (lib/api-games-core) in a sandboxed iframe, only from the https address the server gave.
import { createElement, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';

import { safeUrl } from '@/lib/api-games-core';

export function ApiGameView({ url, onFail }: { url: string; onFail: (why: string) => void; onExit?: () => void }) {
  const src = safeUrl(url);
  useEffect(() => {
    if (!src) onFail('Oyun açılamadı.');
  }, [src, onFail]);
  if (!src) return null;
  return (
    <View style={StyleSheet.absoluteFill}>
      {createElement('iframe', {
        src,
        title: 'Oyun',
        allow: 'autoplay; fullscreen',
        sandbox: 'allow-scripts allow-same-origin allow-forms',
        referrerPolicy: 'no-referrer',
        style: { border: 0, width: '100%', height: '100%', background: '#000' },
      })}
    </View>
  );
}
