// A FlatList that keeps still when its rows change places while somebody is far down (lib/row-heights says why). For the
// lists the app puts in a new order by itself and that carry something tall above the rows. iPhone only for now: there
// it was seen; Android keeps the plain list.
import { useMemo, useState, type ReactNode } from 'react';
import { FlatList, Platform, View, type FlatListProps, type LayoutChangeEvent, type ViewProps } from 'react-native';

import { RowHeights } from '@/lib/row-heights';

type Props<T> = Omit<FlatListProps<T>, 'data' | 'keyExtractor' | 'getItemLayout' | 'CellRendererComponent'> & {
  data: readonly T[];
  keyExtractor: (item: T, index: number) => string;
  /** A row's usual height, used until the first ones are measured. */
  rowGuess: number;
  /** The `gap` of contentContainerStyle, when it has one. */
  rowGap?: number;
};
type CellProps = ViewProps & { cellKey: string; index: number; item: unknown; children?: ReactNode };

export function SteadyList<T>(props: Props<T>) {
  const { rowGuess, rowGap, ...list } = props;
  return Platform.OS === 'ios' ? <Measured {...props} /> : <FlatList {...list} />;
}

function Measured<T>({ rowGuess, rowGap = 0, ...list }: Props<T>) {
  const { data, keyExtractor } = list;
  const [{ rows, Cell }] = useState(() => measuredBy(new RowHeights(rowGuess, rowGap)));
  // A new function with each new order, so the list asks again.
  const placeOf = useMemo(() => {
    const ids = data.map(keyExtractor);
    return (_: unknown, index: number) => {
      rows.order(ids);
      return rows.place(index);
    };
  }, [data, keyExtractor, rows]);
  return <FlatList {...list} getItemLayout={placeOf} CellRendererComponent={Cell} />;
}

/** The view around each row, which tells `rows` where it landed (with getItemLayout the list itself stops measuring). */
function measuredBy(rows: RowHeights) {
  function Cell({ cellKey, index, item: _item, onLayout, ...rest }: CellProps) {
    return (
      <View
        {...rest}
        onLayout={(e: LayoutChangeEvent) => {
          const { y, height } = e.nativeEvent.layout;
          rows.drawn(cellKey, index, y, height);
          onLayout?.(e);
        }}
      />
    );
  }
  return { rows, Cell };
}
