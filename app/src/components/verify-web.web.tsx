// Web: no in-app window (the verification screen has no live checks on the web build); nothing to show.
type Props = { url: string | null; title?: string; onClose: () => void; onBrowser: (url: string) => void };

export function VerifyWeb(_props: Props) {
  return null;
}
