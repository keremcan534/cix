# Telefon sesi on the iPhone (docs/TELEFON_SESI.md): what other apps play goes to the room in the mic's track.
Pod::Spec.new do |s|
  s.name           = 'SimilarPhoneSound'
  s.version        = '1.0.0'
  s.summary        = 'Similar Club phone sound'
  s.description    = 'Takes what other apps play, after the system asks the user, and adds it to the mic of the room'
  s.license        = 'UNLICENSED'
  s.author         = 'Similar Club'
  s.homepage       = 'https://similarclub.online'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  # The place after the voice's cleaning; the versions are the app's own (@livekit/react-native).
  s.dependency 'livekit-react-native'
  s.dependency 'LiveKitWebRTC'

  s.source_files = '**/*.{h,m,mm,swift}'
  s.public_header_files = 'SPPhoneMix.h'
  s.frameworks = 'AVFoundation', 'CoreMedia'
  # Only on iOS 27: linked weakly, or the app wouldn't open on an older iPhone.
  s.weak_frameworks = 'ScreenCaptureKit'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule',
    'CLANG_CXX_LANGUAGE_STANDARD' => 'c++17'
  }
end
