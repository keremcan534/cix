# Güzellik ve filtre on the iPhone (docs/GUZELLIK.md): the shared engine (cpp) with Metal and TensorFlow Lite (ios).
# Here rather than in ios/ because a pod only takes files below its own folder.
Pod::Spec.new do |s|
  s.name           = 'SimilarBeauty'
  s.version        = '1.0.0'
  s.summary        = 'Similar Club camera beauty and colour filters'
  s.description    = 'Finds the face on the phone and draws the camera with the chosen beauty settings and colour look'
  s.license        = 'UNLICENSED'
  s.author         = 'Similar Club'
  s.homepage       = 'https://similarclub.online'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  # The camera's frames; the versions are the app's own (@livekit/react-native-webrtc).
  s.dependency 'livekit-react-native-webrtc'
  s.dependency 'LiveKitWebRTC'
  # TensorFlow Lite's C library, Apache-2.0, Google's own pod.
  s.dependency 'TensorFlowLiteC', '2.17.0'

  s.source_files = 'ios/**/*.{h,m,mm,swift}', 'cpp/**/*.{h,cpp}'
  s.exclude_files = 'cpp/sb_gl.*'
  s.public_header_files = 'ios/SBBeauty.h'
  s.resource_bundles = { 'SimilarBeautyModels' => ['models/*.tflite'] }
  s.frameworks = 'Accelerate', 'AVFoundation', 'AVKit', 'CoreMedia', 'CoreVideo', 'Metal', 'UIKit'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule',
    'CLANG_CXX_LANGUAGE_STANDARD' => 'c++17',
    'GCC_OPTIMIZATION_LEVEL' => '3'
  }
end
