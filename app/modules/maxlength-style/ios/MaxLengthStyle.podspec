Pod::Spec.new do |s|
  s.name           = 'MaxLengthStyle'
  s.version        = '1.0.0'
  s.summary        = 'Field style for text React Native inserts after a maxLength cut'
  s.description    = 'Wraps the multiline React Native text view setAttributedText: so an attribute-less string (an empty field cut by maxLength) gets the field default text attributes.'
  s.author         = 'Goospel'
  s.homepage       = 'https://booktimer.app'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files   = '**/*.swift'
end
