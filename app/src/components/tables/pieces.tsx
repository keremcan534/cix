// The pieces on the tables: Okey's ivory tiles, and the cards of Pişti and Batak. Drawn, so they are sharp at any size.
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { memo } from 'react';
import { Image, StyleSheet, View } from 'react-native';

import { ART, BLACK, GOLD, RED } from '@/components/tables/art';
import { Text } from '@/components/text';
import { cardName, isRedSuit, rankOf, rankText, suitOf } from '@/lib/tables/cards';
import { isFake, isOkey, tileColor, tileName, tileNumber } from '@/lib/tables/tiles';
import { fonts } from '@/theme';

// --- Okey -------------------------------------------------------------------------------------------------------------
/** Sarı, mavi, siyah, kırmızı: engraved, so deep. */
const INK = ['#C98400', '#1260C9', '#20242F', '#D0182F'];
export const tileHeight = (w: number) => Math.round(w * 1.42);

/** Tile `id`, `w` wide. `okey`: the okey's face, so an okey wears its gold edge. */
export const Tile = memo(function Tile({ id, w, okey, lift }: { id: number; w: number; okey?: number; lift?: boolean }) {
  const h = tileHeight(w);
  const wild = okey !== undefined && isOkey(id, okey);
  const r = w * 0.17;
  const ink = INK[tileColor(id)] ?? BLACK;
  return (
    <View style={[p.tile, { width: w, height: h, borderRadius: r }, lift && p.tileLift]} accessibilityLabel={tileName(id, okey)}>
      {/* The tile's side, below its face. */}
      <LinearGradient colors={wild ? [GOLD.light, GOLD.deep] : ['#E9D9B6', '#A8854E']} style={[StyleSheet.absoluteFill, { borderRadius: r }]} />
      <View style={{ flex: 1, marginBottom: Math.max(2, h * 0.06), borderRadius: r, overflow: 'hidden', borderWidth: wild ? Math.max(1.5, w * 0.06) : StyleSheet.hairlineWidth, borderColor: wild ? GOLD.mid : 'rgba(120,90,40,0.5)' }}>
        <LinearGradient colors={wild ? ['#FFFDF2', '#FFEFC2', '#F6D98C'] : ['#FFFDF5', '#F8EED8', '#EADBB9']} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} style={StyleSheet.absoluteFill} />
        <View style={p.center}>
          {isFake(id) ? (
            <View style={{ width: w * 0.66, height: w * 0.66, borderRadius: w, alignItems: 'center', justifyContent: 'center', backgroundColor: '#D02E78', borderWidth: Math.max(1, w * 0.06), borderColor: GOLD.mid }}>
              <Ionicons name="star" size={w * 0.4} color={GOLD.light} />
            </View>
          ) : (
            <>
              {/* A tile is a drawing of a fixed size: the phone's text size doesn't grow its number. */}
              <Text style={{ color: ink, fontFamily: fonts.display, fontSize: h * 0.46, lineHeight: h * 0.54, letterSpacing: tileNumber(id) > 9 ? -h * 0.03 : 0, textShadowColor: 'rgba(255,255,255,0.9)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 0.5 }} numberOfLines={1} allowFontScaling={false}>
                {tileNumber(id)}
              </Text>
              <View style={{ width: w * 0.24, height: w * 0.24, borderRadius: w, backgroundColor: ink, marginTop: -h * 0.01, boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.5)' }} />
            </>
          )}
        </View>
        <LinearGradient pointerEvents="none" colors={['rgba(255,255,255,0.45)', 'rgba(255,255,255,0)']} style={p.tileLight} />
      </View>
    </View>
  );
});

/** A tile face down. */
export const TileBack = memo(function TileBack({ w }: { w: number }) {
  const h = tileHeight(w);
  const r = w * 0.17;
  return (
    <View style={[p.tile, { width: w, height: h, borderRadius: r }]}>
      <LinearGradient colors={['#E9D9B6', '#A8854E']} style={[StyleSheet.absoluteFill, { borderRadius: r }]} />
      <View style={{ flex: 1, marginBottom: Math.max(2, h * 0.06), borderRadius: r, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
        <LinearGradient colors={['#B81F66', '#7D0F42', '#4A0627']} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} style={StyleSheet.absoluteFill} />
        <View style={{ position: 'absolute', left: w * 0.1, right: w * 0.1, top: w * 0.1, bottom: w * 0.1, borderRadius: r * 0.6, borderWidth: 1, borderColor: 'rgba(242,199,110,0.8)' }} />
        <Image source={ART.suits[0]} style={{ width: w * 0.42, height: w * 0.42, tintColor: GOLD.base }} />
      </View>
    </View>
  );
});

// --- Cards ------------------------------------------------------------------------------------------------------------
export const cardHeight = (w: number) => Math.round(w * 1.44);

/** Card `id` face up, `w` wide. `dim`: one that can't be played now. */
export const Card = memo(function Card({ id, w, dim }: { id: number; w: number; dim?: boolean }) {
  const h = cardHeight(w);
  const suit = suitOf(id);
  const rank = rankOf(id);
  const red = isRedSuit(suit);
  const ink = red ? RED : BLACK;
  const r = w * 0.12;
  const court = rank >= 10;
  const text = rankText(id);
  const corner = w * 0.3;
  return (
    <View style={[p.card, { width: w, height: h, borderRadius: r }]} accessibilityLabel={cardName(id)}>
      <LinearGradient colors={['#FFFFFF', '#FBF6EC', '#EFE4D0']} start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: r }]} />
      <View style={{ position: 'absolute', left: w * 0.06, top: h * 0.025, alignItems: 'center', width: w * 0.28 }}>
        <Text style={{ color: ink, fontFamily: fonts.display, fontSize: corner, lineHeight: corner * 1.08, letterSpacing: text === '10' ? -corner * 0.12 : 0 }} allowFontScaling={false} numberOfLines={1}>
          {text}
        </Text>
        <Image source={ART.suits[suit]} style={{ width: w * 0.2, height: w * 0.2, tintColor: ink, marginTop: -h * 0.005 }} />
      </View>
      {court ? (
        <View style={{ position: 'absolute', right: w * 0.09, left: w * 0.36, top: h * 0.14, bottom: h * 0.09, borderRadius: r * 0.7, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
          <LinearGradient colors={red ? ['#FFE3EA', '#F7B3C4'] : ['#E6E4F2', '#B9B6D0']} style={StyleSheet.absoluteFill} />
          <View style={[StyleSheet.absoluteFill, { borderRadius: r * 0.7, borderWidth: 1, borderColor: GOLD.mid }]} />
          <Image source={ART.court[rank]} style={{ width: w * 0.42, height: w * 0.42, tintColor: rank === 10 ? (red ? '#B3163D' : '#3B3766') : '#B07A1E' }} />
          <Image source={ART.suits[suit]} style={{ width: w * 0.26, height: w * 0.26, tintColor: ink, marginTop: h * 0.03 }} />
        </View>
      ) : (
        <View style={{ position: 'absolute', right: w * 0.08, bottom: h * 0.07, left: w * 0.24, top: h * 0.28, alignItems: 'center', justifyContent: 'center' }}>
          {rank === 0 && <View style={{ position: 'absolute', width: w * 0.56, height: w * 0.56, borderRadius: w, backgroundColor: red ? 'rgba(211,18,63,0.10)' : 'rgba(28,26,36,0.08)', borderWidth: 1, borderColor: GOLD.mid }} />}
          <Image source={ART.suits[suit]} style={{ width: w * (rank === 0 ? 0.42 : 0.5), height: w * (rank === 0 ? 0.42 : 0.5), tintColor: ink }} />
        </View>
      )}
      <LinearGradient pointerEvents="none" colors={['rgba(255,255,255,0.28)', 'rgba(255,255,255,0)']} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: '30%', borderTopLeftRadius: r, borderTopRightRadius: r }} />
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: r, borderWidth: 1, borderColor: 'rgba(150,110,40,0.45)' }]} />
      {dim && <View style={[StyleSheet.absoluteFill, { borderRadius: r, backgroundColor: 'rgba(20,8,14,0.5)' }]} />}
    </View>
  );
});

export const CardBack = memo(function CardBack({ w }: { w: number }) {
  return (
    <View style={[p.card, { width: w, height: cardHeight(w), borderRadius: w * 0.12 }]}>
      <Image source={ART.back} style={{ width: w, height: cardHeight(w), borderRadius: w * 0.12 }} />
    </View>
  );
});

const p = StyleSheet.create({
  tile: { boxShadow: '0 3px 5px rgba(0,0,0,0.5)' },
  tileLift: { boxShadow: `0 8px 14px rgba(0,0,0,0.6), 0 0 14px ${GOLD.base}` },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  tileLight: { position: 'absolute', left: 0, right: 0, top: 0, height: '34%' },
  card: { boxShadow: '0 4px 10px rgba(0,0,0,0.5)' },
});
