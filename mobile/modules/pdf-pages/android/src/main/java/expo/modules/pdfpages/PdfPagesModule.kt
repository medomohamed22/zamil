package expo.modules.pdfpages

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import java.io.File
import kotlin.math.max
import kotlin.math.min

/** Draws pages of a PDF on the phone's storage as JPEG pictures, with Android's own PDF renderer. */
class PdfPagesModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PdfPages")

    // uri: a file:// path (picked files are copied to the app's cache). first: 1-based.
    AsyncFunction("render") { uri: String, first: Int, count: Int, longSide: Int ->
      val file = File(requireNotNull(Uri.parse(uri).path) { "Not a file" })
      ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY).use { fd ->
        PdfRenderer(fd).use { pdf ->
          val images = mutableListOf<String>()
          for (i in (first - 1) until min(first - 1 + count, pdf.pageCount)) {
            pdf.openPage(i).use { page ->
              val scale = longSide.toFloat() / max(page.width, page.height)
              val bitmap = Bitmap.createBitmap(max(1, (page.width * scale).toInt()), max(1, (page.height * scale).toInt()), Bitmap.Config.ARGB_8888)
              try {
                // PDF pages are transparent where nothing is drawn.
                bitmap.eraseColor(Color.WHITE)
                page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                val out = ByteArrayOutputStream()
                bitmap.compress(Bitmap.CompressFormat.JPEG, 80, out)
                images.add(Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP))
              } finally {
                bitmap.recycle()
              }
            }
          }
          mapOf("pages" to pdf.pageCount, "images" to images)
        }
      }
    }
  }
}
