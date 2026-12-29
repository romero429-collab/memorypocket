package expo.modules.pocketrecognize

import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import java.io.File
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.max
import kotlin.math.min

/** Decode a recorded file to 16 kHz mono 16-bit PCM for on-device speech recognition. */
object PcmDecoder {
  private const val TARGET_RATE = 16000

  fun decodeTo16kMono(input: File, output: File) {
    val extractor = MediaExtractor()
    extractor.setDataSource(input.absolutePath)
    val track = (0 until extractor.trackCount).firstOrNull { index ->
      extractor.getTrackFormat(index).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true
    } ?: throw IllegalStateException("no audio track")
    extractor.selectTrack(track)
    val format = extractor.getTrackFormat(track)
    val mime = format.getString(MediaFormat.KEY_MIME) ?: throw IllegalStateException("missing mime")
    val codec = MediaCodec.createDecoderByType(mime)
    codec.configure(format, null, null, 0)
    codec.start()

    val pcm = ArrayList<Short>()
    val info = MediaCodec.BufferInfo()
    var inputDone = false
    var outputDone = false
    var sampleRate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
    var channels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)

    while (!outputDone) {
      if (!inputDone) {
        val inIndex = codec.dequeueInputBuffer(10_000)
        if (inIndex >= 0) {
          val buffer = codec.getInputBuffer(inIndex)!!
          val size = extractor.readSampleData(buffer, 0)
          if (size < 0) {
            codec.queueInputBuffer(inIndex, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
            inputDone = true
          } else {
            codec.queueInputBuffer(inIndex, 0, size, extractor.sampleTime, 0)
            extractor.advance()
          }
        }
      }
      val outIndex = codec.dequeueOutputBuffer(info, 10_000)
      when {
        outIndex == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
          val outFormat = codec.outputFormat
          sampleRate = outFormat.getInteger(MediaFormat.KEY_SAMPLE_RATE)
          channels = outFormat.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
        }
        outIndex >= 0 -> {
          val buffer = codec.getOutputBuffer(outIndex)!!
          if (info.size > 0) {
            appendPcm(buffer, info, pcm)
          }
          codec.releaseOutputBuffer(outIndex, false)
          if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) {
            outputDone = true
          }
        }
      }
    }
    codec.stop()
    codec.release()
    extractor.release()

    val mono = downmix(pcm, max(channels, 1))
    val resampled = resample(mono, sampleRate, TARGET_RATE)
    FileOutputStream(output).use { stream ->
      val bytes = ByteBuffer.allocate(resampled.size * 2).order(ByteOrder.LITTLE_ENDIAN)
      for (sample in resampled) bytes.putShort(sample)
      stream.write(bytes.array())
    }
  }

  private fun appendPcm(buffer: ByteBuffer, info: MediaCodec.BufferInfo, out: ArrayList<Short>) {
    buffer.position(info.offset)
    buffer.limit(info.offset + info.size)
    val shorts = buffer.order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
    while (shorts.hasRemaining()) out.add(shorts.get())
  }

  private fun downmix(samples: ArrayList<Short>, channels: Int): ShortArray {
    if (channels <= 1) return ShortArray(samples.size) { index -> samples[index] }
    val frames = samples.size / channels
    val mono = ShortArray(frames)
    for (frame in 0 until frames) {
      var sum = 0
      for (channel in 0 until channels) {
        sum += samples[frame * channels + channel].toInt()
      }
      mono[frame] = (sum / channels).toShort()
    }
    return mono
  }

  private fun resample(input: ShortArray, fromRate: Int, toRate: Int): ShortArray {
    if (fromRate == toRate || input.isEmpty()) return input
    val outLength = max(1, (input.size.toLong() * toRate / fromRate).toInt())
    val output = ShortArray(outLength)
    val ratio = fromRate.toDouble() / toRate.toDouble()
    for (i in output.indices) {
      val src = i * ratio
      val left = min(input.lastIndex, src.toInt())
      val right = min(input.lastIndex, left + 1)
      val frac = src - left
      val sample = input[left] * (1 - frac) + input[right] * frac
      output[i] = sample.toInt().toShort()
    }
    return output
  }
}
