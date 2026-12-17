import AVFoundation
import Foundation
import Observation

/// Text-to-speech with AVSpeechSynthesizer, using the target language's voice.
@MainActor
@Observable
final class SpeechService {
    /// The text currently being spoken, so its button can show "stop".
    private(set) var speakingText: String?

    @ObservationIgnored private let synthesizer = AVSpeechSynthesizer()
    @ObservationIgnored private let delegate = SpeechDelegate()
    @ObservationIgnored private var sessionConfigured = false
    @ObservationIgnored private var currentUtterance: ObjectIdentifier?

    init() {
        synthesizer.delegate = delegate
        delegate.onFinish = { [weak self] finished in
            guard let self, self.currentUtterance == finished else { return }
            self.currentUtterance = nil
            self.speakingText = nil
        }
    }

    func isSpeaking(_ text: String) -> Bool {
        speakingText == text
    }

    func toggle(_ text: String, language: String) {
        if speakingText == text {
            stop()
        } else {
            speak(text, language: language)
        }
    }

    func speak(_ text: String, language: String) {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        configureSessionIfNeeded()
        if synthesizer.isSpeaking {
            synthesizer.stopSpeaking(at: .immediate)
        }
        let utterance = AVSpeechUtterance(string: trimmed)
        if let tag = Languages.tag(for: language) {
            utterance.voice = AVSpeechSynthesisVoice(language: tag)
                ?? AVSpeechSynthesisVoice(language: String(tag.split(separator: "-").first ?? ""))
        }
        utterance.rate = AVSpeechUtteranceDefaultSpeechRate * 0.95
        speakingText = text
        currentUtterance = ObjectIdentifier(utterance)
        synthesizer.speak(utterance)
    }

    func stop() {
        synthesizer.stopSpeaking(at: .immediate)
        currentUtterance = nil
        speakingText = nil
    }

    private func configureSessionIfNeeded() {
        guard !sessionConfigured else { return }
        sessionConfigured = true
        // Play even with the silent switch on, and lower other audio while speaking.
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
    }
}

/// AVSpeechSynthesizerDelegate callbacks arrive off the main actor; hop back before touching state.
private final class SpeechDelegate: NSObject, AVSpeechSynthesizerDelegate {
    var onFinish: (@MainActor (ObjectIdentifier) -> Void)?

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        notify(ObjectIdentifier(utterance))
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        notify(ObjectIdentifier(utterance))
    }

    private func notify(_ id: ObjectIdentifier) {
        let callback = onFinish
        Task { @MainActor in
            callback?(id)
        }
    }
}
