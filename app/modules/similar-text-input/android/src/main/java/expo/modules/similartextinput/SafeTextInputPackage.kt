package expo.modules.similartextinput

import android.content.Context
import android.text.InputType
import android.util.Log
import android.view.MotionEvent
import android.view.ViewGroup
import com.facebook.react.ReactPackage
import com.facebook.react.ViewManagerOnDemandReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.ViewManager
import com.facebook.react.views.text.ReactTextViewManager
import com.facebook.react.views.textinput.ReactEditText
import com.facebook.react.views.textinput.ReactTextInputManager

/**
 * React Native's text input, except that Android's own touch handling can't close the app.
 *
 * With Shift on, a finger on a text field selects text: Android notes the letter under it when it goes down, and
 * selects from there as it moves and lifts. When Shift comes on with the finger already down (the other thumb on the
 * keyboard), nothing was noted, the start is -1, and setting it throws: "IndexOutOfBoundsException: setSpan (-1 ... -1)
 * starts before 0", ArrowKeyMovementMethod.onTouchEvent (Play vitals 1.2.4, Dec 2026). It throws before anything
 * changed, so the cursor just stays where it was.
 */
class SafeEditText(context: Context) : ReactEditText(context) {
  override fun onTouchEvent(ev: MotionEvent): Boolean =
    try {
      super.onTouchEvent(ev)
    } catch (e: IndexOutOfBoundsException) {
      Log.w("SimilarTextInput", "touch: $e")
      true
    }
}

class SafeTextInputManager : ReactTextInputManager() {
  // The same as ReactTextInputManager.createViewInstance, with our field and WholeText.kt's rule.
  override fun createViewInstance(context: ThemedReactContext): ReactEditText {
    val field = SafeEditText(context)
    drawnAsMeasured(field)
    field.inputType = field.inputType and InputType.TYPE_TEXT_FLAG_MULTI_LINE.inv()
    field.returnKeyType = "done"
    field.layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
    return field
  }
}

/** First in MainApplication's list: React Native takes a view's manager from the first package that has its name. */
class SafeTextInputPackage : ReactPackage, ViewManagerOnDemandReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> = emptyList()

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<in Nothing, in Nothing>> = emptyList()

  override fun getViewManagerNames(reactContext: ReactApplicationContext): Collection<String> =
    listOf(ReactTextInputManager.REACT_CLASS, ReactTextViewManager.REACT_CLASS)

  override fun createViewManager(reactContext: ReactApplicationContext, viewManagerName: String): ViewManager<in Nothing, in Nothing>? =
    when (viewManagerName) {
      ReactTextInputManager.REACT_CLASS -> SafeTextInputManager()
      ReactTextViewManager.REACT_CLASS -> WholeTextManager()
      else -> null
    }
}
