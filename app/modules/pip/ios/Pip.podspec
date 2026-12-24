Pod::Spec.new do |s|
  s.name           = 'Pip'
  s.version        = '1.0.0'
  s.summary        = 'Picture-in-Picture timer window for the Hootnote app'
  s.description    = 'Draws the measuring clock into a sample buffer PiP window and reports button, phone call and system signals with timestamps — no decisions in native; JS decides.'
  s.author         = 'Goospel'
  s.homepage       = 'https://booktimer.app'
  s.platforms      = { :ios => '17.0' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true
  s.frameworks     = 'AVKit', 'AVFoundation', 'CallKit', 'CoreMedia', 'CoreVideo'
  s.dependency 'ExpoModulesCore'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files   = '**/*.swift'
end
