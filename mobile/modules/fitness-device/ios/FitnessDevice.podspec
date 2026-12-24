Pod::Spec.new do |s|
    s.name = 'FitnessDevice'
    s.version = '1.0.0'
    s.summary = 'Fitness-Tech HealthKit step totals'
    s.homepage = 'https://developer.apple.com/documentation/healthkit'
    s.license = { :type => 'Proprietary' }
    s.author = 'Fitness-Tech'
    s.platform = :ios, '16.4'
    s.swift_version = '5.9'
    s.source = { :path => '.' }
    s.static_framework = true
    s.dependency 'ExpoModulesCore'
    s.frameworks = 'HealthKit'
    s.source_files = '*.swift'
end
