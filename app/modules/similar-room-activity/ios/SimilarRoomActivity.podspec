# The room's Live Activity (iPhone): starts, updates and ends it for the app (targets/room-activity draws it).
Pod::Spec.new do |s|
  s.name           = 'SimilarRoomActivity'
  s.version        = '1.0.0'
  s.summary        = 'Similar Club room Live Activity'
  s.description    = 'Starts, updates and ends the open room Live Activity'
  s.license        = 'UNLICENSED'
  s.author         = 'Similar Club'
  s.homepage       = 'https://similarclub.online'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.{h,m,swift}'
  s.frameworks = 'ActivityKit'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
