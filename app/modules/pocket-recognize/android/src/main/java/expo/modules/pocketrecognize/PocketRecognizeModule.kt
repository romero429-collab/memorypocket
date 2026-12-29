package expo.modules.pocketrecognize

import android.content.Intent
import android.media.AudioFormat
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.Locale

class PocketRecognizeModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PocketRecognize")

    AsyncFunction("recognitionStatus") {
      val context = appContext.reactContext
      val speech = context != null &&
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
        SpeechRecognizer.isOnDeviceRecognitionAvailable(context)
      mapOf("speech" to speech, "photos" to (context != null))
    }

    AsyncFunction("recognizeImage") { uri: String, promise: Promise ->
      try {
        val context = appContext.reactContext ?: throw IllegalStateException("no context")
        val image = InputImage.fromFilePath(context, fileUri(uri))
        val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        recognizer.process(image)
          .addOnSuccessListener { visionText ->
            val text = visionText.text.trim()
            promise.resolve(result(text.isNotEmpty(), text, if (text.isEmpty()) "empty" else "ok"))
          }
          .addOnFailureListener {
            promise.resolve(result(false, "", "failed"))
          }
      } catch (_: Exception) {
        promise.resolve(result(false, "", "failed"))
      }
    }

    AsyncFunction("transcribeAudio") { uri: String, promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.resolve(result(false, "", "unavailable"))
        return@AsyncFunction
      }
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
        !SpeechRecognizer.isOnDeviceRecognitionAvailable(context)
      ) {
        promise.resolve(result(false, "", "unavailable"))
        return@AsyncFunction
      }
      Thread {
        try {
          val source = fileFromUri(uri)
          val pcm = File(context.cacheDir, "mp-speech-${System.currentTimeMillis()}.pcm")
          PcmDecoder.decodeTo16kMono(source, pcm)
          Handler(Looper.getMainLooper()).post {
            transcribePcm(pcm, promise)
          }
        } catch (_: Exception) {
          promise.resolve(result(false, "", "failed"))
        }
      }.start()
    }
  }

  private fun transcribePcm(pcm: File, promise: Promise) {
    val context = appContext.reactContext
    if (context == null) {
      pcm.delete()
      promise.resolve(result(false, "", "unavailable"))
      return
    }
    val recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
    val descriptor = ParcelFileDescriptor.open(pcm, ParcelFileDescriptor.MODE_READ_ONLY)
    val pieces = ArrayList<String>()
    var finished = false
    fun finish(ok: Boolean, text: String, reason: String) {
      if (finished) return
      finished = true
      try {
        descriptor.close()
      } catch (_: Exception) {
      }
      recognizer.destroy()
      pcm.delete()
      promise.resolve(result(ok, text, reason))
    }
    recognizer.setRecognitionListener(object : RecognitionListener {
      override fun onReadyForSpeech(params: Bundle?) {}
      override fun onBeginningOfSpeech() {}
      override fun onRmsChanged(rmsdB: Float) {}
      override fun onBufferReceived(buffer: ByteArray?) {}
      override fun onEndOfSpeech() {}
      override fun onError(error: Int) {
        val text = pieces.joinToString(" ").trim()
        if (text.isNotEmpty()) finish(true, text, "ok")
        else finish(false, "", if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) "denied" else "failed")
      }
      override fun onResults(results: Bundle?) {
        takeText(results, pieces)
        val text = pieces.joinToString(" ").trim()
        finish(text.isNotEmpty(), text, if (text.isEmpty()) "empty" else "ok")
      }
      override fun onPartialResults(partialResults: Bundle?) {}
      override fun onEvent(eventType: Int, params: Bundle?) {}
      override fun onSegmentResults(segmentResults: Bundle) {
        takeText(segmentResults, pieces)
      }
      override fun onEndOfSegmentedSession() {
        val text = pieces.joinToString(" ").trim()
        finish(text.isNotEmpty(), text, if (text.isEmpty()) "empty" else "ok")
      }
    })
    val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
      putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
      putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.US.toLanguageTag())
      putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
      putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
      putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE, descriptor)
      putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_CHANNEL_COUNT, 1)
      putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_ENCODING, AudioFormat.ENCODING_PCM_16BIT)
      putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_SAMPLING_RATE, 16000)
      putExtra(RecognizerIntent.EXTRA_SEGMENTED_SESSION, RecognizerIntent.EXTRA_AUDIO_SOURCE)
    }
    recognizer.startListening(intent)
  }

  private fun takeText(bundle: Bundle?, into: ArrayList<String>) {
    val said = bundle?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim()
    if (!said.isNullOrEmpty()) into.add(said)
  }

  private fun result(ok: Boolean, text: String, reason: String): Map<String, Any> {
    return mapOf("ok" to ok, "text" to text, "reason" to reason)
  }

  private fun fileUri(uri: String): Uri {
    return if (uri.startsWith("content://") || uri.startsWith("file://")) Uri.parse(uri)
    else Uri.fromFile(File(uri))
  }

  private fun fileFromUri(uri: String): File {
    val parsed = fileUri(uri)
    if (parsed.scheme == "file" || parsed.scheme == null) {
      return File(parsed.path ?: uri.removePrefix("file://"))
    }
    val context = appContext.reactContext ?: throw IllegalStateException("no context")
    val copy = File(context.cacheDir, "mp-audio-${System.currentTimeMillis()}")
    context.contentResolver.openInputStream(parsed).use { input ->
      copy.outputStream().use { output -> input!!.copyTo(output) }
    }
    return copy
  }
}
