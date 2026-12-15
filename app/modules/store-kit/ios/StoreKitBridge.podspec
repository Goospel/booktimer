Pod::Spec.new do |s|
  s.name           = 'StoreKitBridge'
  s.version        = '1.0.0'
  s.summary        = 'StoreKit 2 bridge for the Hootnote app'
  s.description    = 'Products, purchase, unfinished transactions and finish(id) — no decisions in native; JS decides.'
  s.author         = 'Goospel'
  s.homepage       = 'https://booktimer.app'
  s.platforms      = { :ios => '17.0' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true
  s.frameworks     = 'StoreKit'
  s.dependency 'ExpoModulesCore'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files   = '**/*.swift'
end
