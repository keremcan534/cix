-- Açılış ekranı: where the countdown stands and how big it is (owners, 31 Dec 2026; docs/ACILIS_EKRANI.md). It always stood
-- in the middle in huge letters, over whatever the picture had there; now it is dragged into place in the panel's
-- preview. Its centre, in thousandths of the screen's HEIGHT: x from the screen's middle (right is +), y from the top.
-- Both null: the old place. The height for x too, because the picture fills the height and loses its sides: the spot
-- stays on the same point of the picture on every phone.
ALTER TABLE intro_screens ADD COLUMN IF NOT EXISTS countdown_x int CHECK (countdown_x BETWEEN -500 AND 500);
ALTER TABLE intro_screens ADD COLUMN IF NOT EXISTS countdown_y int CHECK (countdown_y BETWEEN 0 AND 1000);
ALTER TABLE intro_screens ADD COLUMN IF NOT EXISTS countdown_size text NOT NULL DEFAULT 'big' CHECK (countdown_size IN ('big', 'small'));
ALTER TABLE intro_screens DROP CONSTRAINT IF EXISTS intro_countdown_spot;
ALTER TABLE intro_screens ADD CONSTRAINT intro_countdown_spot CHECK ((countdown_x IS NULL) = (countdown_y IS NULL));
