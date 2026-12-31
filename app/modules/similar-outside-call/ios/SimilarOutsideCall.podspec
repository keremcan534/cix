# Whether a phone, WhatsApp or FaceTime call goes on while a room is open (lib/outside-call).
Pod::Spec.new do |s|
  s.name           = 'SimilarOutsideCall'
  s.version        = '1.0.0'
  s.summary        = 'Similar Club outside calls'
  s.description    = 'Tells when a call outside the app is answered and when it ends'
  s.license        = 'UNLICENSED'
  s.author         = 'Similar Club'
  s.homepage       = 'https://similarclub.online'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.{h,m,swift}'
  s.frameworks = 'CallKit', 'AVFoundation'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
