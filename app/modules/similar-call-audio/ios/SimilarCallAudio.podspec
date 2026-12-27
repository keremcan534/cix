# Where a 1v1 call sounds now, and the screen going dark at the ear (lib/call-output).
Pod::Spec.new do |s|
  s.name           = 'SimilarCallAudio'
  s.version        = '1.0.0'
  s.summary        = 'Similar Club call audio output'
  s.description    = 'Reads where a call sounds and darkens the screen at the ear'
  s.license        = 'UNLICENSED'
  s.author         = 'Similar Club'
  s.homepage       = 'https://similarclub.online'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.{h,m,swift}'
  s.frameworks = 'AVFoundation', 'UIKit'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
