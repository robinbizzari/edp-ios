# Generate a standalone Tri project from the same settings as project.yml.
# Used on Intel runners where installing XcodeGen can require a source build.
require 'xcodeproj'
require 'yaml'
conf = YAML.load_file('project.yml')['targets']['Tri']
proj = Xcodeproj::Project.new('TriOnly.xcodeproj')
target = proj.new_target(:application, 'Tri', :ios, conf['deploymentTarget'])
target.build_configurations.each do |config|
  config.build_settings.merge!(conf['settings']['base'].transform_values(&:to_s))
  config.build_settings['SWIFT_VERSION'] = '5.0'
  config.build_settings['SDKROOT'] = 'iphoneos'
  config.build_settings['INFOPLIST_FILE'] = 'SupportTri/Info.plist'
end
Dir['Tri/*.swift'].sort.each do |file|
  target.source_build_phase.add_file_reference(proj.main_group.new_file(file))
end
['Tri/Assets.xcassets','Tri/web'].each do |file|
  ref = proj.main_group.new_file(file)
  ref.last_known_file_type = file.end_with?('web') ? 'folder' : 'folder.assetcatalog'
  target.resources_build_phase.add_file_reference(ref)
end
proj.save
scheme = Xcodeproj::XCScheme.new
scheme.configure_with_targets(target, nil, launch_target: true)
scheme.save_as(proj.path, 'Tri', true)
