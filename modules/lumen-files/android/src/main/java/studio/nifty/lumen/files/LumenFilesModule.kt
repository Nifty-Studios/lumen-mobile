package studio.nifty.lumen.files

import android.net.Uri
import android.provider.OpenableColumns
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Looks up the display name of a file shared with Lumen through a content:// link. */
class LumenFilesModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("LumenFiles")

    Function("displayName") { uri: String ->
      val parsed = Uri.parse(uri)
      when (parsed.scheme) {
        "file" -> parsed.lastPathSegment
        "content" -> {
          val resolver = appContext.reactContext?.contentResolver ?: return@Function null
          try {
            resolver.query(parsed, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
              if (c.moveToFirst() && !c.isNull(0)) c.getString(0) else null
            }
          } catch (e: Exception) {
            null
          }
        }
        else -> null
      }
    }
  }
}
