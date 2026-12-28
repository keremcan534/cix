package expo.modules.similartextinput

import android.content.Context
import android.graphics.Canvas
import android.os.Build
import android.text.Layout
import android.view.View.MeasureSpec
import android.widget.TextView
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.views.text.ReactTextView
import com.facebook.react.views.text.ReactTextViewManager
import kotlin.math.ceil

/**
 * An app that targets Android 15 gets a new rule on Android 15 and later: a line's width is the ink its letters cover,
 * not their advances. React Native still measures by advances (TextLayoutManager), so a word whose first letter reaches
 * out of its own advance ("jeton gönder") was moved to a second line that has no room.
 */
fun drawnAsMeasured(view: TextView) {
  if (Build.VERSION.SDK_INT >= 35) view.useBoundsForWidth = false
}

/**
 * React Native's text, except that its last word is never hidden for want of a pixel or two.
 *
 * React Native measures the words, makes the box, and Android lays the words out in it again. Where the two differ by a
 * hair (a phone that rounds each letter's width, a box rounded down), the last word goes to a line outside the box or
 * turns into "…": "iyi akşamlar" read as "iyi" in a room's chat (a box 2-3 pixels short, 28 Dec 2026). Then the letters
 * are drawn that hair narrower, so all of them fit: 3 pixels of 150 are 2%, nobody sees it. (Not past the box's edge:
 * the box clips.) Words that lack more than a third of a line's height stay as they were.
 */
class WholeTextView(context: Context) : ReactTextView(context) {
  private var checked: Layout? = null

  override fun onDraw(canvas: Canvas) {
    keepLastWord()
    super.onDraw(canvas)
  }

  private fun keepLastWord() {
    if (layout == null || layout === checked) return
    // New words, or a new box: from the letters' own width again.
    if (paint.textScaleX != 1f) layOut(1f)
    val given = layout ?: return
    if (!whole(given)) {
      val line = given.getLineBottom(0) - given.getLineTop(0)
      val most = line / 3
      val lacking =
        if (given.lineCount == 1 || room() < line * 3 / 2) {
          // One line: exactly what it lacks.
          listOf(ceil(Layout.getDesiredWidth(text, paint)).toInt() - given.width + 1)
        } else {
          listOf(most / 4, most / 2, most)
        }
      val wide = given.width.toFloat()
      val kept = lacking.any { it in 1..most && whole(layOut(wide / (wide + it))) }
      if (!kept && paint.textScaleX != 1f) layOut(1f)
    }
    checked = layout
  }

  private fun room() = height - compoundPaddingTop - compoundPaddingBottom

  /** Every line is inside the box (half a line of rounding aside) and none ends in "…". */
  private fun whole(laid: Layout?): Boolean {
    if (laid == null || laid.lineCount == 0) return true
    val last = laid.lineCount - 1
    if (laid.getEllipsisCount(last) > 0) return false
    return laid.height - room() < (laid.getLineBottom(last) - laid.getLineTop(last)) / 2
  }

  /**
   * Lays the words out again with the letters this wide. The paint, not setTextScaleX, which would ask for a new pass
   * in the middle of a drawing; TextView makes a new layout when its width changes, so it is measured twice.
   */
  private fun layOut(scale: Float): Layout? {
    paint.textScaleX = scale
    val (w, h) = width to height
    for (at in listOf(w + 1, w)) onMeasure(MeasureSpec.makeMeasureSpec(at, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(h, MeasureSpec.EXACTLY))
    setMeasuredDimension(w, h)
    return layout
  }
}

/** SafeTextInputPackage puts it in front of React Native's own. */
class WholeTextManager : ReactTextViewManager() {
  override fun createViewInstance(context: ThemedReactContext): ReactTextView = WholeTextView(context).also(::drawnAsMeasured)
}
