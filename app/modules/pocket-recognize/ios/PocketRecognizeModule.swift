import AVFoundation
import ExpoModulesCore
import Speech
import UIKit
import Vision

public class PocketRecognizeModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PocketRecognize")

    AsyncFunction("recognitionStatus") { () -> [String: Bool] in
      let speech = SFSpeechRecognizer(locale: Locale(identifier: "en-US"))
      let onDevice = speech?.supportsOnDeviceRecognition == true
      return ["speech": onDevice, "photos": true]
    }

    AsyncFunction("recognizeImage") { (uri: String, promise: Promise) in
      DispatchQueue.global(qos: .userInitiated).async {
        do {
          let text = try Self.readImage(uri)
          promise.resolve(Self.result(ok: !text.isEmpty, text: text, reason: text.isEmpty ? "empty" : "ok"))
        } catch {
          promise.resolve(Self.result(ok: false, text: "", reason: "failed"))
        }
      }
    }

    AsyncFunction("transcribeAudio") { (uri: String, promise: Promise) in
      Self.transcribe(uri) { payload in
        promise.resolve(payload)
      }
    }
  }

  private static func result(ok: Bool, text: String, reason: String) -> [String: Any] {
    ["ok": ok, "text": text, "reason": reason]
  }

  private static func fileUrl(_ uri: String) -> URL? {
    if uri.hasPrefix("file://") {
      return URL(string: uri)
    }
    if uri.hasPrefix("/") {
      return URL(fileURLWithPath: uri)
    }
    return URL(string: uri)
  }

  private static func readImage(_ uri: String) throws -> String {
    guard let url = fileUrl(uri) else {
      throw NSError(domain: "PocketRecognize", code: 1)
    }
    let data = try Data(contentsOf: url)
    guard let image = UIImage(data: data), let cgImage = image.cgImage else {
      throw NSError(domain: "PocketRecognize", code: 2)
    }
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = true
    let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
    try handler.perform([request])
    let lines = (request.results ?? []).compactMap { observation in
      observation.topCandidates(1).first?.string
    }
    return lines.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
  }

  private static func transcribe(_ uri: String, done: @escaping ([String: Any]) -> Void) {
    SFSpeechRecognizer.requestAuthorization { status in
      guard status == .authorized else {
        done(result(ok: false, text: "", reason: status == .denied || status == .restricted ? "denied" : "unavailable"))
        return
      }
      guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "en-US")), recognizer.isAvailable else {
        done(result(ok: false, text: "", reason: "unavailable"))
        return
      }
      guard recognizer.supportsOnDeviceRecognition else {
        done(result(ok: false, text: "", reason: "unavailable"))
        return
      }
      guard let url = fileUrl(uri) else {
        done(result(ok: false, text: "", reason: "failed"))
        return
      }
      recognizeFile(url: url, recognizer: recognizer, done: done)
    }
  }

  /// Feed the file in slices so a recording longer than about a minute still
  /// stays on the device. Network recognition is never requested.
  private static func recognizeFile(
    url: URL,
    recognizer: SFSpeechRecognizer,
    done: @escaping ([String: Any]) -> Void
  ) {
    DispatchQueue.global(qos: .userInitiated).async {
      do {
        let slices = try pcmSlices(url: url, sliceSeconds: 50)
        if slices.isEmpty {
          done(result(ok: false, text: "", reason: "empty"))
          return
        }
        recognizeSlices(slices, recognizer: recognizer, index: 0, collected: [], done: done)
      } catch {
        recognizeUrl(url: url, recognizer: recognizer, done: done)
      }
    }
  }

  private static func recognizeUrl(
    url: URL,
    recognizer: SFSpeechRecognizer,
    done: @escaping ([String: Any]) -> Void
  ) {
    let request = SFSpeechURLRecognitionRequest(url: url)
    request.requiresOnDeviceRecognition = true
    request.shouldReportPartialResults = false
    recognizer.recognitionTask(with: request) { result, error in
      if let error = error {
        done(Self.result(ok: false, text: "", reason: error.localizedDescription.isEmpty ? "failed" : "failed"))
        return
      }
      guard let result = result, result.isFinal else { return }
      let text = result.bestTranscription.formattedString.trimmingCharacters(in: .whitespacesAndNewlines)
      done(Self.result(ok: !text.isEmpty, text: text, reason: text.isEmpty ? "empty" : "ok"))
    }
  }

  private static func recognizeSlices(
    _ slices: [AVAudioPCMBuffer],
    recognizer: SFSpeechRecognizer,
    index: Int,
    collected: [String],
    done: @escaping ([String: Any]) -> Void
  ) {
    if index >= slices.count {
      let text = collected.joined(separator: " ").trimmingCharacters(in: .whitespacesAndNewlines)
      done(result(ok: !text.isEmpty, text: text, reason: text.isEmpty ? "empty" : "ok"))
      return
    }
    let request = SFSpeechAudioBufferRecognitionRequest()
    request.requiresOnDeviceRecognition = true
    request.shouldReportPartialResults = false
    request.append(slices[index])
    request.endAudio()
    recognizer.recognitionTask(with: request) { result, error in
      if error != nil {
        if collected.isEmpty {
          done(Self.result(ok: false, text: "", reason: "failed"))
        } else {
          let text = collected.joined(separator: " ")
          done(Self.result(ok: true, text: text, reason: "ok"))
        }
        return
      }
      guard let result = result, result.isFinal else { return }
      var next = collected
      let piece = result.bestTranscription.formattedString.trimmingCharacters(in: .whitespacesAndNewlines)
      if !piece.isEmpty {
        next.append(piece)
      }
      recognizeSlices(slices, recognizer: recognizer, index: index + 1, collected: next, done: done)
    }
  }

  private static func pcmSlices(url: URL, sliceSeconds: Double) throws -> [AVAudioPCMBuffer] {
    let file = try AVAudioFile(forReading: url)
    let format = file.processingFormat
    let framesPerSlice = AVAudioFrameCount(max(1, sliceSeconds * format.sampleRate))
    var slices: [AVAudioPCMBuffer] = []
    while file.framePosition < file.length {
      let remaining = AVAudioFrameCount(file.length - file.framePosition)
      let count = min(framesPerSlice, remaining)
      guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: count) else {
        break
      }
      try file.read(into: buffer, frameCount: count)
      if buffer.frameLength == 0 {
        break
      }
      slices.append(buffer)
    }
    return slices
  }
}
