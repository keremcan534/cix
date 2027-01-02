// The "loading" under a long list. The list keeps it as long as older ones may follow, far below the screen: it moves
// only once the end is near (lib/near-end), not for as long as the list is open.
import { BrandLoader } from '@/components/fx/brand-loader';
import { useCell } from '@/lib/cell';
import { MotionScope } from '@/lib/motion-scope';
import type { NearEnd } from '@/lib/near-end';

export function EndLoader({ near }: { near: NearEnd }) {
  return (
    <MotionScope on={useCell(near)}>
      <BrandLoader size={20} />
    </MotionScope>
  );
}
