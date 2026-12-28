// Where every row of a list sits, learned from the rows that were drawn. React Native guesses the place of a row that
// moved as "average height × its number" and forgets what stands above the first row (the greeting, the tiles, the
// tabs). On a list that is put in a new order while somebody is far down, the empty space kept for the rows out of
// sight came out wrong by the height of that top part: the list jumped, drew other rows, was right again, jumped back,
// and never stopped (an iPhone on Ana Sayfa, 28 Dec 2026). With the real places there is nothing to correct.

export type RowPlace = { index: number; offset: number; length: number };

export class RowHeights {
  private heights = new Map<string, number>();
  private sum = 0;
  /** Where the first row starts: everything above it. */
  private top = 0;
  private ids: readonly string[] = [];
  private offsets: number[] | null = null;
  private readonly guess: number;
  private readonly gap: number;

  /** `guess`: a row's height before any was measured. `gap`: the space the list leaves between two rows. */
  constructor(guess: number, gap = 0) {
    this.guess = guess;
    this.gap = gap;
  }

  /** The rows in the order they are drawn now. */
  order(ids: readonly string[]) {
    if (ids.length === this.ids.length && ids.every((id, i) => id === this.ids[i])) return;
    this.ids = ids;
    this.offsets = null;
  }

  /** A row was drawn: `y` from the top of the list's content. */
  drawn(id: string, index: number, y: number, height: number) {
    if (index === 0 && y !== this.top) {
      this.top = y;
      this.offsets = null;
    }
    const was = this.heights.get(id);
    if (was === height) return;
    this.heights.set(id, height);
    this.sum += height - (was ?? 0);
    this.offsets = null;
  }

  place(index: number): RowPlace {
    const at = (this.offsets ??= this.count());
    return { index, offset: at[index] ?? this.top, length: this.height(index) };
  }

  private height(index: number) {
    return this.heights.get(this.ids[index]!) ?? (this.heights.size ? this.sum / this.heights.size : this.guess);
  }

  private count() {
    const at: number[] = [];
    let y = this.top;
    for (let i = 0; i < this.ids.length; i++) {
      at.push(y);
      y += this.height(i) + this.gap;
    }
    return at;
  }
}
