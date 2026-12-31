# Apple's token for the mark on a banned iPhone (docs/BANLI_TELEFON.md).
Pod::Spec.new do |s|
  s.name           = 'SimilarDeviceCheck'
  s.version        = '1.0.0'
  s.summary        = 'Similar Club device check'
  s.description    = "Gives Apple's DeviceCheck token for this phone"
  s.license        = 'UNLICENSED'
  s.author         = 'Similar Club'
  s.homepage       = 'https://similarclub.online'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.{h,m,swift}'
  s.frameworks = 'DeviceCheck'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
